import "server-only";

import type {
  AgentRecord,
  AgentsListResponse,
  ApprovalRecord,
  ApprovalsListResponse,
  AuditListResponse,
  AuditLogRecord,
  ChannelHealthResponse,
  ChannelSetting,
  ChannelSettingsResponse,
  CostSummaryResponse,
  GeneralSettings,
  GeneralSettingsResponse,
  HealthResponse,
  MemoryListResponse,
  MemorySessionRecord,
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaPolicyRecord,
  MfaVerifyResponse,
  ScimGroupRoleMappingRecord,
  ScimTokenRecord,
  SamlConfigRecord,
  PolicyRuleRecord,
  PolicyRulesResponse,
  RecoveryStatusResponse,
  LdapConfigRecord,
  LdapSyncResult,
  MarketplaceCreateSkillRequest,
  MarketplaceCreateSkillResponse,
  MarketplaceCreateVersionRequest,
  MarketplaceCreateVersionResponse,
  MarketplacePublishSkillRequest,
  MarketplacePublishSkillResponse,
  MarketplaceSkillDetailResponse,
  MarketplaceSkillsResponse,
  MarketplaceTakedownSkillRequest,
  MarketplaceTakedownSkillResponse,
  SemanticMemorySearchResponse,
  PublisherKycSessionRequest,
  PublisherKycSessionResponse,
  PublisherKeyUpsertRequest,
  PublisherKeyUpsertResponse,
  PublisherStatusResponse,
  PublisherUpsertRequest,
  PublisherUpsertResponse,
  SkillHarnessRunRequest,
  SkillHarnessRunResponse,
  SkillRuntimeEventRequest,
  SkillRuntimeEventResponse,
  UpdateLdapConfigRequest,
  UpdateMfaPolicyRequest,
  UpdateSamlConfigRequest,
  UpsertScimGroupRoleMappingRequest,
  UpsertPolicyRuleRequest,
  WorkflowDebugAbortResponse,
  WorkflowDebugCreateSessionRequest,
  WorkflowDebugCreateSessionResponse,
  WorkflowDebugStepResponse,
  WorkflowDryRunRequest,
  WorkflowDryRunResponse,
  WorkflowVisualizeRequest,
  WorkflowVisualizeResponse,
  WorkflowValidateRequest,
  WorkflowValidateResponse
} from "@clawos/shared-types";
import type { Channel } from "@clawos/shared-types";

import { getGatewayTokenFromCookies, getGatewayUrl } from "./gateway-auth";

interface GatewayRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  csrf?: boolean;
}

async function gatewayRequest(pathname: string, options: GatewayRequestOptions = {}): Promise<Response> {
  const token = await getGatewayTokenFromCookies();
  const gatewayUrl = getGatewayUrl();
  const headers = new Headers();

  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }

  if (token) {
    headers.set("authorization", `Bearer ${token}`);
  }
  if (options.csrf) {
    headers.set("x-csrf-token", process.env.GATEWAY_CSRF_SECRET ?? "change-me");
  }

  try {
    return await fetch(`${gatewayUrl}${pathname}`, {
      method: options.method ?? "GET",
      headers,
      cache: "no-store",
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
    });
  } catch {
    // Gateway unreachable (ECONNREFUSED) — return a synthetic 503 so callers
    // hit the existing `!response.ok` branch instead of crashing SSR.
    return new Response(JSON.stringify({ error: "gateway_unreachable" }), {
      status: 503,
      headers: { "content-type": "application/json" }
    });
  }
}

export async function getHealth(): Promise<HealthResponse | null> {
  try {
    const response = await fetch(`${getGatewayUrl()}/api/v1/health`, { cache: "no-store" });
    if (!response.ok) {
      return null;
    }

    return (await response.json()) as HealthResponse;
  } catch {
    return null;
  }
}

export async function listAgents(limit = 20): Promise<{ agents: AgentRecord[]; nextCursor?: string }> {
  const response = await gatewayRequest(`/api/v1/agents?limit=${limit}`);
  if (!response.ok) {
    return {
      agents: []
    };
  }

  const payload = (await response.json()) as AgentsListResponse;
  return payload;
}

export async function createAgent(input: {
  name: string;
  model: string;
  status?: "active" | "paused" | "error";
}): Promise<boolean> {
  const response = await gatewayRequest("/api/v1/agents", {
    method: "POST",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function updateAgent(
  agentId: string,
  input: {
    name?: string;
    model?: string;
    status?: "active" | "paused" | "error";
    config?: Record<string, unknown>;
  }
): Promise<boolean> {
  const response = await gatewayRequest(`/api/v1/agents/${encodeURIComponent(agentId)}`, {
    method: "PATCH",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function deleteAgent(agentId: string): Promise<boolean> {
  const response = await gatewayRequest(`/api/v1/agents/${encodeURIComponent(agentId)}`, {
    method: "DELETE",
    csrf: true
  });
  return response.status === 204;
}

export async function listApprovals(
  status: "pending" | "approved" | "rejected" | "expired" = "pending",
  limit = 20
): Promise<{ approvals: ApprovalRecord[]; nextCursor?: string }> {
  const response = await gatewayRequest(`/api/v1/approvals?status=${status}&limit=${limit}`);
  if (!response.ok) {
    return {
      approvals: []
    };
  }

  const payload = (await response.json()) as ApprovalsListResponse;
  return payload;
}

export async function decideApproval(approvalId: string, decision: "approved" | "rejected"): Promise<boolean> {
  const response = await gatewayRequest(`/api/v1/approvals/${encodeURIComponent(approvalId)}`, {
    method: "POST",
    csrf: true,
    body: {
      decision
    }
  });
  return response.ok;
}

export async function listAudit(params: {
  status?: string;
  action?: string;
  traceId?: string;
  limit?: number;
}): Promise<{ records: AuditLogRecord[]; nextCursor?: string }> {
  const search = new URLSearchParams();
  if (params.status) {
    search.set("status", params.status);
  }
  if (params.action) {
    search.set("action", params.action);
  }
  if (params.traceId) {
    search.set("traceId", params.traceId);
  }
  search.set("limit", String(params.limit ?? 40));

  const response = await gatewayRequest(`/api/v1/audit?${search.toString()}`);
  if (!response.ok) {
    return {
      records: []
    };
  }

  const payload = (await response.json()) as AuditListResponse;
  return payload;
}

export async function listMemory(params: {
  userId?: string;
  channel?: Channel;
  sessionId?: string;
  limit?: number;
} = {}): Promise<{ sessions: MemorySessionRecord[] }> {
  const search = new URLSearchParams();
  if (params.userId) {
    search.set("userId", params.userId);
  }
  if (params.channel) {
    search.set("channel", params.channel);
  }
  if (params.sessionId) {
    search.set("sessionId", params.sessionId);
  }
  search.set("limit", String(params.limit ?? 40));

  const response = await gatewayRequest(`/api/v1/memory?${search.toString()}`);
  if (!response.ok) {
    return {
      sessions: []
    };
  }

  const payload = (await response.json()) as MemoryListResponse;
  return payload;
}

export async function searchSemanticMemory(params: {
  query: string;
  userId?: string;
  channel?: Channel;
  topK?: number;
}): Promise<SemanticMemorySearchResponse | null> {
  const query = params.query.trim();
  if (!query) {
    return null;
  }

  const search = new URLSearchParams();
  search.set("query", query);
  if (params.userId) {
    search.set("userId", params.userId);
  }
  if (params.channel) {
    search.set("channel", params.channel);
  }
  search.set("topK", String(params.topK ?? 5));

  const response = await gatewayRequest(`/api/v1/memory/semantic/search?${search.toString()}`);
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as SemanticMemorySearchResponse;
}

export async function getRecoveryStatus(): Promise<RecoveryStatusResponse | null> {
  const response = await gatewayRequest("/api/v1/recovery/status");
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as RecoveryStatusResponse;
}

export async function listChannelSettings(): Promise<ChannelSetting[]> {
  const response = await gatewayRequest("/api/v1/settings/channels");
  if (!response.ok) {
    return [];
  }

  const payload = (await response.json()) as ChannelSettingsResponse;
  return payload.channels;
}

export async function listChannelHealth(): Promise<ChannelHealthResponse["channels"]> {
  const response = await gatewayRequest("/api/v1/channels/health");
  if (!response.ok) {
    return [];
  }

  const payload = (await response.json()) as ChannelHealthResponse;
  return payload.channels;
}

export async function getCostSummary(): Promise<CostSummaryResponse | null> {
  const response = await gatewayRequest("/api/v1/cost/summary");
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as CostSummaryResponse;
}

export async function listPolicyRules(): Promise<PolicyRuleRecord[]> {
  const response = await gatewayRequest("/api/v1/policy/rules");
  if (!response.ok) {
    return [];
  }

  const payload = (await response.json()) as PolicyRulesResponse;
  return payload.rules;
}

export async function createPolicyRule(input: UpsertPolicyRuleRequest): Promise<PolicyRuleRecord | null> {
  const response = await gatewayRequest("/api/v1/policy/rules", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { rule: PolicyRuleRecord };
  return payload.rule;
}

export async function updatePolicyRule(
  ruleId: string,
  input: UpsertPolicyRuleRequest
): Promise<PolicyRuleRecord | null> {
  const response = await gatewayRequest(`/api/v1/policy/rules/${encodeURIComponent(ruleId)}`, {
    method: "PUT",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { rule: PolicyRuleRecord };
  return payload.rule;
}

export async function deletePolicyRule(ruleId: string): Promise<boolean> {
  const response = await gatewayRequest(`/api/v1/policy/rules/${encodeURIComponent(ruleId)}`, {
    method: "DELETE",
    csrf: true
  });
  if (!response.ok) {
    return false;
  }

  const payload = (await response.json()) as { removed: boolean };
  return payload.removed;
}

export async function validateWorkflow(
  input: WorkflowValidateRequest
): Promise<WorkflowValidateResponse | null> {
  const response = await gatewayRequest("/api/v1/workflows/validate", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as WorkflowValidateResponse;
}

export async function visualizeWorkflow(
  input: WorkflowVisualizeRequest
): Promise<WorkflowVisualizeResponse | null> {
  const response = await gatewayRequest("/api/v1/workflows/visualize", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as WorkflowVisualizeResponse;
}

export async function dryRunWorkflow(
  input: WorkflowDryRunRequest
): Promise<WorkflowDryRunResponse | null> {
  const response = await gatewayRequest("/api/v1/workflows/dry-run", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as WorkflowDryRunResponse;
}

export async function createWorkflowDebugSession(
  input: WorkflowDebugCreateSessionRequest
): Promise<WorkflowDebugCreateSessionResponse | null> {
  const response = await gatewayRequest("/api/v1/workflows/debug/session", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as WorkflowDebugCreateSessionResponse;
}

export async function stepWorkflowDebugSession(
  sessionId: string
): Promise<WorkflowDebugStepResponse | null> {
  const response = await gatewayRequest(
    `/api/v1/workflows/debug/${encodeURIComponent(sessionId)}/step`,
    {
      method: "POST",
      csrf: true,
      body: {}
    }
  );
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as WorkflowDebugStepResponse;
}

export async function abortWorkflowDebugSession(
  sessionId: string
): Promise<WorkflowDebugAbortResponse | null> {
  const response = await gatewayRequest(
    `/api/v1/workflows/debug/${encodeURIComponent(sessionId)}/abort`,
    {
      method: "POST",
      csrf: true,
      body: {}
    }
  );
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as WorkflowDebugAbortResponse;
}

export async function listMarketplaceSkills(params: {
  search?: string;
  category?: string;
  status?: "draft" | "published" | "disabled" | "takedown";
  trustScoreMin?: number;
  limit?: number;
  cursor?: string;
} = {}): Promise<MarketplaceSkillsResponse> {
  const searchParams = new URLSearchParams();
  if (params.search) {
    searchParams.set("search", params.search);
  }
  if (params.category) {
    searchParams.set("category", params.category);
  }
  if (params.status) {
    searchParams.set("status", params.status);
  }
  if (typeof params.trustScoreMin === "number") {
    searchParams.set("trustScoreMin", String(params.trustScoreMin));
  }
  if (typeof params.limit === "number") {
    searchParams.set("limit", String(params.limit));
  }
  if (params.cursor) {
    searchParams.set("cursor", params.cursor);
  }

  const suffix = searchParams.toString();
  const response = await gatewayRequest(`/api/v1/marketplace/skills${suffix ? `?${suffix}` : ""}`);
  if (!response.ok) {
    return {
      skills: []
    };
  }

  return (await response.json()) as MarketplaceSkillsResponse;
}

export async function getMarketplaceSkillDetail(
  skillId: string
): Promise<MarketplaceSkillDetailResponse | null> {
  const response = await gatewayRequest(`/api/v1/marketplace/skills/${encodeURIComponent(skillId)}`);
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MarketplaceSkillDetailResponse;
}

export async function upsertMarketplacePublisher(
  input: PublisherUpsertRequest
): Promise<PublisherUpsertResponse | null> {
  const response = await gatewayRequest("/api/v1/marketplace/publishers/me", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as PublisherUpsertResponse;
}

export async function getMarketplacePublisherStatus(): Promise<PublisherStatusResponse | null> {
  const response = await gatewayRequest("/api/v1/marketplace/publishers/me");
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as PublisherStatusResponse;
}

export async function createPublisherKycSession(
  input: PublisherKycSessionRequest = {}
): Promise<PublisherKycSessionResponse | null> {
  const response = await gatewayRequest("/api/v1/publishers/kyc/session", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as PublisherKycSessionResponse;
}

export async function upsertPublisherKey(
  input: PublisherKeyUpsertRequest
): Promise<PublisherKeyUpsertResponse | null> {
  const response = await gatewayRequest("/api/v1/marketplace/publishers/me/keys", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as PublisherKeyUpsertResponse;
}

export async function createMarketplaceSkill(
  input: MarketplaceCreateSkillRequest
): Promise<MarketplaceCreateSkillResponse | null> {
  const response = await gatewayRequest("/api/v1/marketplace/skills", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MarketplaceCreateSkillResponse;
}

export async function createMarketplaceSkillVersion(
  skillId: string,
  input: MarketplaceCreateVersionRequest
): Promise<MarketplaceCreateVersionResponse | null> {
  const response = await gatewayRequest(
    `/api/v1/marketplace/skills/${encodeURIComponent(skillId)}/versions`,
    {
      method: "POST",
      csrf: true,
      body: input
    }
  );
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MarketplaceCreateVersionResponse;
}

export async function publishMarketplaceSkill(
  skillId: string,
  input: MarketplacePublishSkillRequest
): Promise<MarketplacePublishSkillResponse | null> {
  const response = await gatewayRequest(
    `/api/v1/marketplace/skills/${encodeURIComponent(skillId)}/publish`,
    {
      method: "POST",
      csrf: true,
      body: input
    }
  );
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MarketplacePublishSkillResponse;
}

export async function takedownMarketplaceSkill(
  skillId: string,
  input: MarketplaceTakedownSkillRequest
): Promise<MarketplaceTakedownSkillResponse | null> {
  const response = await gatewayRequest(
    `/api/v1/marketplace/skills/${encodeURIComponent(skillId)}/takedown`,
    {
      method: "POST",
      csrf: true,
      body: input
    }
  );
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MarketplaceTakedownSkillResponse;
}

export async function runSkillHarness(
  input: SkillHarnessRunRequest
): Promise<SkillHarnessRunResponse | null> {
  const response = await gatewayRequest("/api/v1/skills/harness/run", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as SkillHarnessRunResponse;
}

export async function reportMarketplaceRuntimeEvent(
  input: SkillRuntimeEventRequest
): Promise<SkillRuntimeEventResponse | null> {
  const response = await gatewayRequest("/api/v1/marketplace/runtime/events", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as SkillRuntimeEventResponse;
}

export async function getGeneralSettings(): Promise<GeneralSettings | null> {
  const response = await gatewayRequest("/api/v1/settings/general");
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as GeneralSettingsResponse;
  return payload.settings;
}

export async function updateChannelSetting(
  channel: Channel,
  enabled: boolean
): Promise<boolean> {
  const response = await gatewayRequest(`/api/v1/settings/channels/${channel}`, {
    method: "PUT",
    csrf: true,
    body: {
      enabled
    }
  });
  return response.ok;
}

export async function updateGeneralSettings(input: {
  defaultModel?: string;
  auditRetentionDays?: number;
  maintenanceMode?: boolean;
}): Promise<boolean> {
  const response = await gatewayRequest("/api/v1/settings/general", {
    method: "PUT",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function getSamlStatus(): Promise<SamlConfigRecord | null> {
  const response = await gatewayRequest("/api/v1/identity/saml");
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { config: SamlConfigRecord };
  return payload.config;
}

export async function updateSamlConfig(input: UpdateSamlConfigRequest): Promise<boolean> {
  const response = await gatewayRequest("/api/v1/identity/saml", {
    method: "PUT",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function getSamlMetadata(workspaceId?: string): Promise<string | null> {
  const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
  const response = await gatewayRequest(`/api/v1/identity/saml/metadata${query}`);
  if (!response.ok) {
    return null;
  }

  return response.text();
}

export async function listScimTokens(): Promise<ScimTokenRecord[]> {
  const response = await gatewayRequest("/api/v1/identity/scim/tokens");
  if (!response.ok) {
    return [];
  }

  const payload = (await response.json()) as { tokens: ScimTokenRecord[] };
  return payload.tokens;
}

export async function createScimToken(input: {
  name: string;
  ttlDays?: number;
}): Promise<{ token: string; record: ScimTokenRecord } | null> {
  const response = await gatewayRequest("/api/v1/identity/scim/tokens", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as { token: string; record: ScimTokenRecord };
}

export async function revokeScimToken(tokenId: string): Promise<boolean> {
  const response = await gatewayRequest(`/api/v1/identity/scim/tokens/${encodeURIComponent(tokenId)}`, {
    method: "DELETE",
    csrf: true
  });
  if (!response.ok) {
    return false;
  }

  const payload = (await response.json()) as { revoked: boolean };
  return payload.revoked;
}

export async function listScimMappings(): Promise<ScimGroupRoleMappingRecord[]> {
  const response = await gatewayRequest("/api/v1/identity/scim/mappings");
  if (!response.ok) {
    return [];
  }

  const payload = (await response.json()) as { mappings: ScimGroupRoleMappingRecord[] };
  return payload.mappings;
}

export async function upsertScimMapping(
  input: UpsertScimGroupRoleMappingRequest
): Promise<ScimGroupRoleMappingRecord | null> {
  const response = await gatewayRequest("/api/v1/identity/scim/mappings", {
    method: "PUT",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { mapping: ScimGroupRoleMappingRecord };
  return payload.mapping;
}

export async function getLdapConfig(): Promise<LdapConfigRecord | null> {
  const response = await gatewayRequest("/api/v1/identity/ldap");
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { config: LdapConfigRecord };
  return payload.config;
}

export async function updateLdapConfig(input: UpdateLdapConfigRequest): Promise<boolean> {
  const response = await gatewayRequest("/api/v1/identity/ldap", {
    method: "PUT",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function runLdapSync(input: {
  dryRun?: boolean;
  users?: Array<{
    userName: string;
    displayName?: string;
    email?: string;
    groups?: string[];
  }>;
}): Promise<LdapSyncResult | null> {
  const response = await gatewayRequest("/api/v1/identity/ldap/sync", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as LdapSyncResult;
}

export async function getMfaPolicy(): Promise<MfaPolicyRecord | null> {
  const response = await gatewayRequest("/api/v1/identity/mfa/policy");
  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { policy: MfaPolicyRecord };
  return payload.policy;
}

export async function updateMfaPolicy(input: UpdateMfaPolicyRequest): Promise<boolean> {
  const response = await gatewayRequest("/api/v1/identity/mfa/policy", {
    method: "PUT",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function enrollMfa(input: {
  accountName?: string;
  issuer?: string;
} = {}): Promise<MfaEnrollResponse | null> {
  const response = await gatewayRequest("/api/v1/identity/mfa/enroll", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MfaEnrollResponse;
}

export async function verifyMfaEnrollment(input: {
  enrollmentId: string;
  code: string;
}): Promise<boolean> {
  const response = await gatewayRequest("/api/v1/identity/mfa/enroll/verify", {
    method: "POST",
    csrf: true,
    body: input
  });
  return response.ok;
}

export async function createMfaChallenge(intent: string): Promise<MfaChallengeResponse | null> {
  const response = await gatewayRequest("/api/v1/identity/mfa/challenge", {
    method: "POST",
    csrf: true,
    body: {
      intent
    }
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MfaChallengeResponse;
}

export async function verifyMfaChallenge(input: {
  challengeId: string;
  code: string;
}): Promise<MfaVerifyResponse | null> {
  const response = await gatewayRequest("/api/v1/identity/mfa/verify", {
    method: "POST",
    csrf: true,
    body: input
  });
  if (!response.ok) {
    return null;
  }

  return (await response.json()) as MfaVerifyResponse;
}
