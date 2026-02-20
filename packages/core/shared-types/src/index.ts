export type Channel =
  | "webchat"
  | "slack"
  | "whatsapp"
  | "telegram"
  | "discord"
  | "teams"
  | "signal"
  | "lark"
  | "feishu"
  | "imessage";
export type Role = "owner" | "admin" | "operator" | "viewer";
export type WorkspaceRole = Role;
export type PolicyAction = "allow" | "deny" | "require_approval";
export type MessageStatus = "processing" | "pending_approval";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";
export type AgentStatus = "active" | "paused" | "error";
export type PromptGuardDecision = "allow" | "require_approval" | "deny";
export type SecurityErrorCode =
  | "prompt_injection_blocked"
  | "ws_origin_forbidden"
  | "ssrf_blocked"
  | "secret_access_denied"
  | "mfa_required";

export interface UserClaims {
  sub: string;
  role: Role;
  workspaceId: string;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface WorkspaceMemberRecord {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  createdAtMs: number;
  updatedAtMs: number;
}

export type WorkspaceInviteStatus = "pending" | "accepted" | "expired" | "revoked";

export interface WorkspaceInviteRecord {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  status: WorkspaceInviteStatus;
  createdAtMs: number;
  expiresAtMs: number;
  acceptedAtMs?: number;
  acceptedByUserId?: string;
}

export interface WorkspacesListResponse {
  workspaces: WorkspaceRecord[];
}

export interface CreateWorkspaceRequest {
  name: string;
}

export interface CreateWorkspaceResponse {
  workspace: WorkspaceRecord;
}

export interface WorkspaceMembersResponse {
  workspace: WorkspaceRecord;
  members: WorkspaceMemberRecord[];
}

export interface UpdateWorkspaceMemberRoleRequest {
  role: WorkspaceRole;
}

export interface UpdateWorkspaceMemberRoleResponse {
  membership: WorkspaceMemberRecord;
}

export interface RemoveWorkspaceMemberResponse {
  removed: boolean;
}

export interface CreateWorkspaceInviteRequest {
  email: string;
  role: WorkspaceRole;
  ttlMinutes?: number;
}

export interface CreateWorkspaceInviteResponse {
  invite: WorkspaceInviteRecord;
}

export interface AcceptWorkspaceInviteRequest {
  email: string;
}

export interface AcceptWorkspaceInviteResponse {
  workspace: WorkspaceRecord;
  membership: WorkspaceMemberRecord;
}

export interface WorkspaceAgentConfigRecord {
  workspaceId: string;
  config: Record<string, unknown>;
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface UpdateWorkspaceAgentConfigRequest {
  config: Record<string, unknown>;
}

export interface UpdateWorkspaceAgentConfigResponse {
  workspaceId: string;
  config: Record<string, unknown>;
  updatedAtMs: number;
}

export interface ApiError {
  error: string | SecurityErrorCode;
  message: string;
  details?: string[];
}

export interface MessageRequest {
  channel: Channel;
  content: string;
  agentId?: string;
  sessionId?: string;
}

export interface MessageAcceptedResponse {
  traceId: string;
  status: MessageStatus;
  policyAction?: PolicyAction;
  sessionId?: string;
  approvalId?: string;
  streamUrl?: string;
}

export interface ValidationErrorResponse {
  error: string;
  issues: string[];
}

export interface PromptScanResult {
  sanitizedInput: string;
  score: number;
  matchedPatterns: string[];
  features: string[];
  subscores: {
    pattern: number;
    lexical: number;
    structural: number;
    canary: number;
  };
  canaryViolation: boolean;
  decision: PromptGuardDecision;
  reason: string;
  version: string;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  uptime: number;
  version: string;
}

export interface MetricsStatusResponse {
  generatedAtMs: number;
  processUptimeSeconds: number;
  processResidentMemoryBytes: number;
  processHeapUsedBytes: number;
  processCpuUserSeconds: number;
  processCpuSystemSeconds: number;
  auditTotal: number;
  auditSuccess: number;
  auditDenied: number;
  auditError: number;
  auditTimeout: number;
  auditPending: number;
}

export interface ApprovalRecord {
  id: string;
  traceId: string;
  action: string;
  plan: Record<string, unknown>;
  status: ApprovalStatus;
  reason: string;
  createdAtMs: number;
  expiresAtMs: number;
  decidedAtMs?: number;
  decidedBy?: string;
}

export interface ApprovalsListResponse {
  approvals: ApprovalRecord[];
  nextCursor?: string;
}

export interface ApprovalDecisionRequest {
  decision: "approved" | "rejected";
}

export interface AgentExecutionEvent {
  type: "plan_created" | "step_started" | "step_completed" | "approval_required" | "done" | "error";
  traceId: string;
  timestamp: number;
  payload?: Record<string, unknown>;
}

export interface AgentExecuteRequest {
  channel: Channel;
  content: string;
  agentId?: string;
  sessionId?: string;
}

export interface AgentExecuteResponse extends MessageAcceptedResponse {
  events: AgentExecutionEvent[];
}

export interface AgentRecord {
  id: string;
  workspaceId?: string;
  name: string;
  model: string;
  status: AgentStatus;
  config?: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AgentsListResponse {
  agents: AgentRecord[];
  nextCursor?: string;
}

export interface CreateAgentRequest {
  name: string;
  model: string;
  status?: AgentStatus;
  config?: Record<string, unknown>;
}

export interface CreateAgentResponse {
  agent: AgentRecord;
}

export interface UpdateAgentRequest {
  name?: string;
  model?: string;
  status?: AgentStatus;
  config?: Record<string, unknown>;
}

export interface UpdateAgentResponse {
  agent: AgentRecord;
}

export type AuditStatus = "success" | "denied" | "error" | "timeout" | "pending";

export interface AuditLogRecord {
  id: string;
  traceId: string;
  action: string;
  status: AuditStatus;
  createdAtMs: number;
  redactionApplied: boolean;
  retentionExpiresAtMs?: number;
  userId?: string;
  channel?: Channel;
  tool?: string;
  toolCalls?: number;
  modelTokens?: number;
  input?: unknown;
  output?: unknown;
  details?: string[];
  latencyMs?: number;
  cost?: number;
}

export interface AuditListResponse {
  records: AuditLogRecord[];
  nextCursor?: string;
}

export interface RecoveryStatusResponse {
  pendingWalCount: number;
  deadLetterCount: number;
  healthy: boolean;
  lastHeartbeatAtMs: number;
  lastCheckpointAtMs?: number;
  workerPool?: ExecutionWorkerPoolStatus;
}

export interface ExecutionWorkerPoolStatus {
  workers: number;
  minWorkers: number;
  maxWorkers: number;
  activeWorkers: number;
  queuedJobs: number;
  maxQueueSize: number;
  autoscalingEnabled: boolean;
  scaleUpAtQueueDepth: number;
  scaleDownAtQueueDepth: number;
  totalSubmitted: number;
  totalCompleted: number;
  totalRejected: number;
  peakQueueDepth: number;
  oldestQueuedAtMs?: number;
  lastScaleAtMs?: number;
}

export interface RecoveryDeadLetterRecord {
  id: string;
  traceId: string;
  operation: string;
  reason: string;
  payload: unknown;
  createdAtMs: number;
  replayCount: number;
}

export interface RecoveryReplayResponse {
  record: RecoveryDeadLetterRecord;
}

export interface ChannelSetting {
  channel: Channel;
  enabled: boolean;
}

export interface ChannelSettingsResponse {
  channels: ChannelSetting[];
}

export interface UpdateChannelSettingRequest {
  enabled: boolean;
}

export interface GeneralSettings {
  defaultModel: string;
  auditRetentionDays: number;
  maintenanceMode: boolean;
}

export interface GeneralSettingsResponse {
  settings: GeneralSettings;
}

export interface UpdateGeneralSettingsRequest {
  defaultModel?: string;
  auditRetentionDays?: number;
  maintenanceMode?: boolean;
}

export type MemoryRole = "user" | "assistant" | "system";

export interface MemoryEntryRecord {
  id: string;
  role: MemoryRole;
  content: string;
  createdAtMs: number;
}

export interface MemorySessionRecord {
  workspaceId: string;
  userId: string;
  sessionId: string;
  channel: Channel;
  summary?: string;
  entries: MemoryEntryRecord[];
  updatedAtMs: number;
}

export interface MemoryListResponse {
  sessions: MemorySessionRecord[];
}

export interface MemoryDeleteResponse {
  deletedSessions: number;
}

export interface SemanticMemoryRecord {
  id: string;
  workspaceId: string;
  userId: string;
  channel?: Channel;
  content: string;
  metadata?: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
  score?: number;
}

export interface CreateSemanticMemoryRequest {
  content: string;
  channel?: Channel;
  metadata?: Record<string, unknown>;
}

export interface CreateSemanticMemoryResponse {
  memory: SemanticMemoryRecord;
}

export interface SemanticMemorySearchResponse {
  query: string;
  ragContext: string;
  memories: SemanticMemoryRecord[];
}

export type EdgeNodeStatus = "online" | "draining" | "offline";

export interface EdgeNodeRecord {
  id: string;
  name: string;
  platform: string;
  arch: string;
  version?: string;
  capabilities: string[];
  labels?: Record<string, string>;
  status: EdgeNodeStatus;
  createdAtMs: number;
  updatedAtMs: number;
  lastHeartbeatAtMs: number;
  metrics?: Record<string, number>;
}

export interface RegisterEdgeNodeRequest {
  id?: string;
  name: string;
  platform: string;
  arch: string;
  version?: string;
  capabilities?: string[];
  labels?: Record<string, string>;
}

export interface RegisterEdgeNodeResponse {
  node: EdgeNodeRecord;
}

export interface EdgeNodesResponse {
  nodes: EdgeNodeRecord[];
}

export interface EdgeHeartbeatRequest {
  version?: string;
  capabilities?: string[];
  metrics?: Record<string, number>;
}

export interface EdgeHeartbeatResponse {
  node: EdgeNodeRecord;
}

export interface EdgeDrainRequest {
  reason?: string;
}

export interface EdgeDrainResponse {
  node: EdgeNodeRecord;
}

export type OtaChannel = "canary" | "stable" | "broad";
export type OtaNodeStatus = "applied" | "failed" | "rolled_back";

export interface OtaReleaseRecord {
  id: string;
  channel: OtaChannel;
  version: string;
  artifactUrl: string;
  manifestSignature: string;
  checksum: string;
  notes?: string;
  createdAtMs: number;
  createdByUserId: string;
}

export interface OtaNodeReportRecord {
  id: string;
  nodeId: string;
  releaseId: string;
  status: OtaNodeStatus;
  message?: string;
  createdAtMs: number;
}

export interface CreateOtaReleaseRequest {
  channel: OtaChannel;
  version: string;
  artifactUrl: string;
  manifestSignature: string;
  checksum: string;
  notes?: string;
}

export interface CreateOtaReleaseResponse {
  release: OtaReleaseRecord;
}

export interface OtaManifestResponse {
  release: OtaReleaseRecord;
}

export interface CreateOtaNodeReportRequest {
  releaseId: string;
  status: OtaNodeStatus;
  message?: string;
}

export interface CreateOtaNodeReportResponse {
  report: OtaNodeReportRecord;
}

export type GraphRelationType = "co_occurs" | "references";

export interface GraphEntityRecord {
  id: string;
  workspaceId: string;
  value: string;
  score: number;
  createdAtMs: number;
  updatedAtMs: number;
  metadata?: Record<string, unknown>;
}

export interface GraphRelationRecord {
  id: string;
  workspaceId: string;
  sourceEntityId: string;
  targetEntityId: string;
  type: GraphRelationType;
  weight: number;
  createdAtMs: number;
  updatedAtMs: number;
  metadata?: Record<string, unknown>;
}

export interface GraphIngestRequest {
  content: string;
  channel?: Channel;
  metadata?: Record<string, unknown>;
}

export interface GraphIngestResponse {
  entities: GraphEntityRecord[];
  relations: GraphRelationRecord[];
}

export interface GraphSearchResponse {
  query: string;
  entities: GraphEntityRecord[];
  relations: GraphRelationRecord[];
}

export interface GraphSubgraphResponse {
  entity: GraphEntityRecord;
  relatedEntities: GraphEntityRecord[];
  relations: GraphRelationRecord[];
}

export interface VoiceTranscribeRequest {
  audioBase64?: string;
  text?: string;
  language?: string;
}

export interface VoiceTranscribeResponse {
  transcript: string;
  model: "whisper";
  confidence: number;
  durationMs: number;
}

export interface VoiceSynthesizeRequest {
  text: string;
  voice?: string;
  format?: "wav" | "pcm";
}

export interface VoiceSynthesizeResponse {
  audioBase64: string;
  mimeType: string;
  model: "piper";
  durationMs: number;
}

export interface VisionAnalyzeRequest {
  imageBase64: string;
  prompt?: string;
  mimeType?: string;
}

export interface VisionAnalyzeResponse {
  caption: string;
  tags: string[];
  model: "vision-lite";
  confidence: number;
  durationMs: number;
}

export type PolicyEditorAction = "deny" | "require_approval";

export interface PolicyRuleRecord {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  action: PolicyEditorAction;
  reason: string;
  match: {
    toolNameContains?: string;
    contentPattern?: string;
    channel?: Channel;
    role?: Role;
    dataClass?: "public" | "internal" | "confidential" | "pii";
    outsideBusinessHours?: boolean;
  };
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PolicyRulesResponse {
  rules: PolicyRuleRecord[];
}

export interface UpsertPolicyRuleRequest {
  name: string;
  enabled?: boolean;
  priority?: number;
  action: PolicyEditorAction;
  reason: string;
  match?: {
    toolNameContains?: string;
    contentPattern?: string;
    channel?: Channel;
    role?: Role;
    dataClass?: "public" | "internal" | "confidential" | "pii";
    outsideBusinessHours?: boolean;
  };
}

export interface UpsertPolicyRuleResponse {
  rule: PolicyRuleRecord;
}

export interface DeletePolicyRuleResponse {
  removed: boolean;
}

export type BudgetAction = "ok" | "notify" | "degrade" | "stop";

export interface CostTimelinePoint {
  day: string;
  requestCount: number;
  totalTokens: number;
  totalCost: number;
}

export interface CostSummaryResponse {
  currency: "USD";
  budgetLimitUsd: number;
  totalCostUsd: number;
  totalTokens: number;
  requestCount: number;
  budgetUsagePercent: number;
  budgetAction: BudgetAction;
  generatedAtMs: number;
  timeline: CostTimelinePoint[];
}

export interface WorkflowStep {
  id: string;
  tool: string;
  input?: Record<string, unknown>;
  when?: string;
}

export interface WorkflowDefinition {
  name: string;
  version: string;
  steps: WorkflowStep[];
}

export interface WorkflowValidateRequest {
  format: "yaml" | "json";
  source: string;
}

export interface WorkflowValidateResponse {
  valid: boolean;
  workflow?: WorkflowDefinition;
  issues?: string[];
}

export interface WorkflowVisualizeRequest {
  format: "yaml" | "json";
  source: string;
}

export type WorkflowVisualizerEdgeType = "default" | "conditional";

export interface WorkflowVisualizerNode {
  stepId: string;
  tool: string;
  index: number;
  when?: string;
}

export interface WorkflowVisualizerEdge {
  id: string;
  fromStepId: string;
  toStepId: string;
  type: WorkflowVisualizerEdgeType;
  condition?: string;
}

export interface WorkflowVisualizationGraph {
  nodes: WorkflowVisualizerNode[];
  edges: WorkflowVisualizerEdge[];
  entryStepId?: string;
  terminalStepIds: string[];
}

export interface WorkflowVisualizeResponse {
  valid: boolean;
  graph?: WorkflowVisualizationGraph;
  issues?: string[];
}

export type PublisherVerificationStatus = "unverified" | "pending" | "verified" | "rejected";
export type SkillPackageStatus = "draft" | "published" | "disabled" | "takedown";
export type SkillVersionStatus = "draft" | "published" | "disabled" | "takedown";
export type SkillScanStatus = "pending" | "passed" | "failed";
export type SkillHarnessStatus = "passed" | "failed";
export type WorkflowDebugSessionStatus = "running" | "paused" | "completed" | "aborted";

export interface SkillPermissionManifest {
  tools: string[];
  domains?: string[];
  paths?: string[];
  maxTimeoutMs?: number;
}

export interface SkillManifest {
  name: string;
  version: string;
  description?: string;
  permissions: SkillPermissionManifest;
  entrypoint?: string;
}

export interface PublisherRecord {
  id: string;
  workspaceId: string;
  userId: string;
  displayName: string;
  verificationStatus: PublisherVerificationStatus;
  trustScore: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PublisherVerificationRecord {
  id: string;
  workspaceId: string;
  publisherId: string;
  provider: "stripe_identity";
  externalSessionId: string;
  status: PublisherVerificationStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PublisherKeyRecord {
  id: string;
  workspaceId: string;
  publisherId: string;
  algorithm: "gpg";
  armoredPublicKey: string;
  createdAtMs: number;
  revokedAtMs?: number;
}

export interface SkillPackageRecord {
  id: string;
  workspaceId: string;
  publisherId: string;
  slug: string;
  name: string;
  description?: string;
  category?: string;
  status: SkillPackageStatus;
  trustScore: number;
  latestVersion?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SkillVersionRecord {
  id: string;
  workspaceId: string;
  skillId: string;
  version: string;
  manifest: SkillManifest;
  signature: string;
  signatureVerified: boolean;
  sbom?: string;
  artifactDigest: string;
  status: SkillVersionStatus;
  scanStatus: SkillScanStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SkillScanFinding {
  id: string;
  category: "cve" | "malware";
  severity: "low" | "medium" | "high" | "critical";
  message: string;
}

export interface SkillScanRecord {
  id: string;
  workspaceId: string;
  skillId: string;
  versionId: string;
  status: SkillScanStatus;
  vulnerabilities: number;
  malwareDetections: number;
  findings: SkillScanFinding[];
  createdAtMs: number;
}

export interface SkillAnomalyRecord {
  id: string;
  workspaceId: string;
  skillId: string;
  versionId?: string;
  severity: "medium" | "high" | "critical";
  reason: string;
  createdAtMs: number;
}

export interface SkillTakedownRecord {
  id: string;
  workspaceId: string;
  skillId: string;
  versionId?: string;
  reason: string;
  source: "system" | "admin";
  createdAtMs: number;
}

export interface MarketplaceSkillsResponse {
  skills: SkillPackageRecord[];
  nextCursor?: string;
}

export interface MarketplaceSkillDetailResponse {
  skill: SkillPackageRecord;
  versions: SkillVersionRecord[];
  scans: SkillScanRecord[];
  anomalies: SkillAnomalyRecord[];
  takedowns: SkillTakedownRecord[];
}

export interface MarketplaceCreateSkillRequest {
  slug: string;
  name: string;
  description?: string;
  category?: string;
}

export interface MarketplaceCreateSkillResponse {
  skill: SkillPackageRecord;
}

export interface MarketplaceCreateVersionRequest {
  version: string;
  manifest: SkillManifest;
  signature: string;
  artifactDigest: string;
  sbom?: string;
}

export interface MarketplaceCreateVersionResponse {
  version: SkillVersionRecord;
  scan: SkillScanRecord;
}

export interface MarketplacePublishSkillRequest {
  versionId: string;
}

export interface MarketplacePublishSkillResponse {
  skill: SkillPackageRecord;
  version: SkillVersionRecord;
  trustScore: number;
}

export interface MarketplaceTakedownSkillRequest {
  reason: string;
}

export interface MarketplaceTakedownSkillResponse {
  skill: SkillPackageRecord;
  takedown: SkillTakedownRecord;
}

export interface PublisherUpsertRequest {
  displayName: string;
}

export interface PublisherUpsertResponse {
  publisher: PublisherRecord;
}

export interface PublisherKeyUpsertRequest {
  algorithm: "gpg";
  armoredPublicKey: string;
}

export interface PublisherKeyUpsertResponse {
  key: PublisherKeyRecord;
}

export interface PublisherKycSessionRequest {
  returnUrl?: string;
}

export interface PublisherKycSessionResponse {
  verification: PublisherVerificationRecord;
  redirectUrl: string;
}

export interface PublisherKycWebhookRequest {
  externalSessionId: string;
  status: "verified" | "rejected";
}

export interface PublisherKycWebhookResponse {
  verification: PublisherVerificationRecord;
  publisher: PublisherRecord;
}

export interface PublisherStatusResponse {
  publisher: PublisherRecord;
  verifications: PublisherVerificationRecord[];
  keys: PublisherKeyRecord[];
}

export interface SkillHarnessRunRequest {
  skillId: string;
  versionId?: string;
  scenario: string;
  expectedTools?: string[];
}

export interface SkillHarnessRunResponse {
  status: SkillHarnessStatus;
  assertions: string[];
  violations: string[];
  durationMs: number;
}

export interface SkillsListResponse {
  skills: SkillPackageRecord[];
  nextCursor?: string;
}

export interface SkillManageCreateRequest {
  slug: string;
  name: string;
  description?: string;
  category?: string;
}

export interface SkillManageCreateResponse {
  skill: SkillPackageRecord;
}

export interface SkillManageDeleteResponse {
  skill: SkillPackageRecord;
  removed: boolean;
}

export interface VaultSecretCreateRequest {
  value: string;
  metadata?: Record<string, string>;
}

export interface VaultSecretCreateResponse {
  ref: string;
}

export interface VaultSecretsListResponse {
  refs: string[];
}

export interface VaultSecretDeleteRequest {
  ref: string;
}

export interface VaultSecretDeleteResponse {
  removed: boolean;
}

export interface WorkflowDryRunRequest {
  format: "yaml" | "json";
  source: string;
  mockResults?: Record<string, unknown>;
}

export interface WorkflowDryRunStepResult {
  stepId: string;
  tool: string;
  status: "simulated" | "skipped";
  output?: unknown;
  reason?: string;
}

export interface WorkflowDryRunResponse {
  workflow?: WorkflowDefinition;
  valid: boolean;
  issues?: string[];
  steps: WorkflowDryRunStepResult[];
}

export interface WorkflowDebugEvent {
  stepId: string;
  index: number;
  status: "executed" | "breakpoint" | "completed";
  output?: unknown;
}

export interface WorkflowDebugSessionRecord {
  id: string;
  workspaceId: string;
  status: WorkflowDebugSessionStatus;
  workflowName: string;
  workflowVersion: string;
  currentStepIndex: number;
  breakpoints: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface WorkflowDebugCreateSessionRequest {
  format: "yaml" | "json";
  source: string;
  breakpoints?: string[];
  mockResults?: Record<string, unknown>;
}

export interface WorkflowDebugCreateSessionResponse {
  session: WorkflowDebugSessionRecord;
  preview: WorkflowDryRunStepResult[];
  issues?: string[];
}

export interface WorkflowDebugStepResponse {
  session: WorkflowDebugSessionRecord;
  event?: WorkflowDebugEvent;
}

export interface WorkflowDebugAbortResponse {
  session: WorkflowDebugSessionRecord;
}

export interface SkillRuntimeEventRequest {
  skillId: string;
  versionId?: string;
  event: string;
  detail?: string;
}

export interface SkillRuntimeEventResponse {
  anomalies: SkillAnomalyRecord[];
  takedowns: SkillTakedownRecord[];
}

export type ChannelHealthStatus = "healthy" | "degraded" | "down";

export interface ChannelHealthRecord {
  channel: Channel;
  status: ChannelHealthStatus;
  enabled: boolean;
  messageCount: number;
  errorCount: number;
  errorRate: number;
  averageLatencyMs: number;
  updatedAtMs: number;
  detail?: string;
}

export interface ChannelHealthResponse {
  channels: ChannelHealthRecord[];
}

export type UserAuthLevel = "standard" | "step_up";

export interface SamlAttributeMapping {
  email: string;
  displayName: string;
  externalId: string;
  groups: string;
}

export interface SamlConfigRecord {
  enabled: boolean;
  spEntityId: string;
  acsUrl: string;
  sloUrl?: string;
  idpEntityId?: string;
  idpSsoUrl?: string;
  idpMetadataXml?: string;
  idpCertificatePem?: string;
  defaultWorkspaceId: string;
  defaultRole: Role;
  attributeMapping: SamlAttributeMapping;
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface SamlStatusResponse {
  config: SamlConfigRecord;
}

export interface UpdateSamlConfigRequest {
  enabled?: boolean;
  spEntityId?: string;
  acsUrl?: string;
  sloUrl?: string;
  idpEntityId?: string;
  idpSsoUrl?: string;
  idpMetadataXml?: string;
  idpCertificatePem?: string;
  defaultWorkspaceId?: string;
  defaultRole?: Role;
  attributeMapping?: Partial<SamlAttributeMapping>;
}

export interface SamlLoginInitRequest {
  relayState?: string;
  workspaceId?: string;
}

export interface SamlLoginInitResponse {
  requestId: string;
  redirectUrl: string;
  relayState?: string;
}

export interface SamlAcsRequest {
  assertion: string;
  relayState?: string;
}

export interface SamlAcsResponse {
  token: string;
  userId: string;
  workspaceId: string;
  role: Role;
}

export interface ScimTokenRecord {
  id: string;
  workspaceId: string;
  name: string;
  createdAtMs: number;
  lastUsedAtMs?: number;
  expiresAtMs?: number;
  revokedAtMs?: number;
}

export interface CreateScimTokenRequest {
  name: string;
  ttlDays?: number;
}

export interface CreateScimTokenResponse {
  token: string;
  record: ScimTokenRecord;
}

export interface ScimTokensResponse {
  tokens: ScimTokenRecord[];
}

export interface ScimUserRecord {
  id: string;
  workspaceId: string;
  userName: string;
  displayName?: string;
  active: boolean;
  role: Role;
  emails: string[];
  externalId?: string;
  groups: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ScimGroupRecord {
  id: string;
  workspaceId: string;
  displayName: string;
  externalId?: string;
  memberUserIds: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ScimUsersResponse {
  users: ScimUserRecord[];
}

export interface ScimGroupsResponse {
  groups: ScimGroupRecord[];
}

export interface ScimProvisionResult {
  created: number;
  updated: number;
  deleted: number;
  warnings: string[];
}

export interface ScimGroupRoleMappingRecord {
  id: string;
  externalGroup: string;
  workspaceId: string;
  role: Role;
  updatedAtMs: number;
}

export interface UpsertScimGroupRoleMappingRequest {
  externalGroup: string;
  workspaceId: string;
  role: Role;
}

export interface ScimGroupRoleMappingsResponse {
  mappings: ScimGroupRoleMappingRecord[];
}

export interface LdapConfigRecord {
  enabled: boolean;
  host: string;
  port: number;
  useTls: boolean;
  bindDn: string;
  bindSecretRef?: string;
  baseDn: string;
  userFilter: string;
  groupFilter: string;
  defaultWorkspaceId: string;
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface UpdateLdapConfigRequest {
  enabled?: boolean;
  host?: string;
  port?: number;
  useTls?: boolean;
  bindDn?: string;
  bindSecret?: string;
  baseDn?: string;
  userFilter?: string;
  groupFilter?: string;
  defaultWorkspaceId?: string;
}

export interface LdapConfigResponse {
  config: LdapConfigRecord;
}

export interface LdapSyncRequest {
  dryRun?: boolean;
  users?: Array<{
    userName: string;
    displayName?: string;
    email?: string;
    groups?: string[];
  }>;
}

export interface LdapSyncResult {
  startedAtMs: number;
  completedAtMs: number;
  dryRun: boolean;
  syncedUsers: number;
  syncedGroups: number;
  warnings: string[];
}

export interface MfaPolicyRecord {
  workspaceId: string;
  enabled: boolean;
  requiredRoles: Role[];
  stepUpTtlMinutes: number;
  criticalActions: string[];
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface UpdateMfaPolicyRequest {
  enabled?: boolean;
  requiredRoles?: Role[];
  stepUpTtlMinutes?: number;
  criticalActions?: string[];
}

export interface MfaPolicyResponse {
  policy: MfaPolicyRecord;
}

export interface MfaEnrollmentRecord {
  id: string;
  workspaceId: string;
  userId: string;
  status: "pending" | "active" | "disabled";
  createdAtMs: number;
  verifiedAtMs?: number;
}

export interface MfaEnrollResponse {
  enrollment: MfaEnrollmentRecord;
  otpauthUri: string;
  secretPreview: string;
}

export interface MfaVerifyEnrollmentRequest {
  enrollmentId: string;
  code: string;
}

export interface MfaChallengeRequest {
  intent: string;
}

export interface MfaChallengeResponse {
  challengeId: string;
  intent: string;
  expiresAtMs: number;
}

export interface MfaVerifyRequest {
  challengeId: string;
  code: string;
}

export interface MfaVerifyResponse {
  verified: boolean;
  stepUpToken?: string;
  expiresAtMs?: number;
}

export type SiemProvider = "splunk" | "elk" | "datadog";
export type SiemDeliveryStatus = "queued" | "delivered" | "failed";

export interface SiemConfigRecord {
  workspaceId: string;
  enabled: boolean;
  provider: SiemProvider;
  endpoint: string;
  index?: string;
  apiKeyRef?: string;
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface UpdateSiemConfigRequest {
  enabled?: boolean;
  provider?: SiemProvider;
  endpoint?: string;
  index?: string;
  apiKey?: string;
}

export interface SiemDeliveryRecord {
  id: string;
  workspaceId: string;
  auditId: string;
  status: SiemDeliveryStatus;
  attempts: number;
  createdAtMs: number;
  deliveredAtMs?: number;
  lastError?: string;
}

export interface SiemStatusResponse {
  config: SiemConfigRecord;
  recentDeliveries: SiemDeliveryRecord[];
}

export interface OTelConfigRecord {
  workspaceId: string;
  enabled: boolean;
  endpoint?: string;
  serviceName: string;
  sampleRate: number;
  headers: Record<string, string>;
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface UpdateOTelConfigRequest {
  enabled?: boolean;
  endpoint?: string;
  serviceName?: string;
  sampleRate?: number;
  headers?: Record<string, string>;
}

export interface OTelMetricsSnapshot {
  generatedAtMs: number;
  totalExecutions: number;
  successCount: number;
  deniedCount: number;
  errorCount: number;
  timeoutCount: number;
  averageLatencyMs: number;
  p95LatencyMs: number;
  totalToolCalls: number;
  totalModelTokens: number;
  totalCost: number;
}

export interface OTelStatusResponse {
  config: OTelConfigRecord;
  metrics: OTelMetricsSnapshot;
  activeTraces: number;
}

export type DlpAction = "allow" | "mask" | "deny";

export interface DlpRuleRecord {
  id: string;
  workspaceId: string;
  name: string;
  enabled: boolean;
  priority: number;
  action: DlpAction;
  pattern: string;
  replaceWith?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UpsertDlpRuleRequest {
  name: string;
  enabled?: boolean;
  priority?: number;
  action: DlpAction;
  pattern: string;
  replaceWith?: string;
}

export interface DlpRulesResponse {
  rules: DlpRuleRecord[];
}

export interface UpsertDlpRuleResponse {
  rule: DlpRuleRecord;
}

export interface DeleteDlpRuleResponse {
  removed: boolean;
}

export interface DlpScanResult {
  blocked: boolean;
  redactedOutput: unknown;
  matchedRules: string[];
}

export type AuditRetentionMode = "limited" | "unlimited";

export interface AuditRetentionPolicyRecord {
  workspaceId: string;
  mode: AuditRetentionMode;
  retentionDays?: number;
  updatedAtMs: number;
  updatedByUserId?: string;
}

export interface UpdateAuditRetentionPolicyRequest {
  mode?: AuditRetentionMode;
  retentionDays?: number;
}

export interface AuditRetentionPolicyResponse {
  policy: AuditRetentionPolicyRecord;
}

export type AdminStreamEventType =
  | "agent.created"
  | "agent.updated"
  | "agent.deleted"
  | "approval.created"
  | "approval.updated"
  | "audit.appended"
  | "recovery.status_changed"
  | "message.execution"
  | "policy.updated"
  | "cost.budget_warning"
  | "channel.health_changed"
  | "workflow.validated"
  | "identity.saml_updated"
  | "identity.scim_sync"
  | "identity.ldap_sync"
  | "identity.mfa_challenge"
  | "observability.siem_updated"
  | "observability.siem_delivery"
  | "observability.otel_updated"
  | "security.dlp_updated"
  | "audit.retention_updated"
  | "edge.node_registered"
  | "edge.node_heartbeat"
  | "edge.node_drained"
  | "ota.release_created"
  | "ota.report_received"
  | "graph.memory_ingested"
  | "voice.transcribed"
  | "voice.synthesized"
  | "vision.analyzed"
  | "talk.session_event"
  | "marketplace.skill_published"
  | "marketplace.skill_takedown"
  | "marketplace.publisher_verified"
  | "marketplace.scan_completed"
  | "marketplace.anomaly_detected"
  | "workflow.debug_event"
  | "channel.imessage_event"
  | "channel.slack_event"
  | "channel.whatsapp_event"
  | "channel.telegram_event"
  | "channel.agent_event";

export interface AdminStreamEvent {
  type: AdminStreamEventType;
  timestamp: number;
  payload?: Record<string, unknown>;
}
