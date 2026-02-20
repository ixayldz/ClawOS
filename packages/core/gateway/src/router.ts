import type { AgentRuntime } from "@clawos/agent";
import type { AuditLogger } from "@clawos/audit";
import type { CostManager } from "./cost/manager.js";
import type { MemoryManager } from "@clawos/memory";
import type { SemanticMemoryManager } from "@clawos/memory";
import type { PolicyEngine } from "@clawos/policy-engine";
import type { RecoveryService } from "@clawos/recovery";
import type { SandboxRunner } from "@clawos/sandbox";
import type { OutputFirewall, PromptGuard, WsOriginValidator } from "@clawos/security";
import type { VaultService } from "@clawos/vault";
import type { FastifyInstance } from "fastify";

import type { AgentStore } from "./agents/store.js";
import type { ApprovalStore } from "./approval/store.js";
import type { InMemoryAuditRetentionPolicyStore } from "./audit/retention-store.js";
import type { InMemoryChannelHealthStore } from "./channel-health/store.js";
import type { InMemoryEdgeNodeStore } from "./edge/store.js";
import type { InMemoryEdgeOtaStore } from "./edge/ota-store.js";
import type { InMemoryGraphMemoryStore } from "./graph-memory/store.js";
import type { InMemoryMarketplaceStore } from "./marketplace/store.js";
import { registerChannelRoutes } from "./routes/channels.js";
import { registerCostRoutes } from "./routes/cost.js";
import { registerEdgeRoutes } from "./routes/edge.js";
import { registerGraphMemoryRoutes } from "./routes/graph-memory.js";
import { registerMarketplaceRoutes } from "./routes/marketplace.js";
import type { AdminEventBus } from "./realtime/admin-event-bus.js";
import type { ExecutionStreamBus } from "./realtime/execution-stream-bus.js";
import { registerAdminStreamRoute } from "./routes/admin-stream.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { registerAgentManagementRoutes } from "./routes/agents.js";
import { registerApprovalRoutes } from "./routes/approvals.js";
import { registerAuditRoutes } from "./routes/audit.js";
import type { InMemoryLdapStore } from "./identity/ldap/store.js";
import type { InMemoryMfaStore } from "./identity/mfa/store.js";
import type { InMemorySamlStore } from "./identity/saml/store.js";
import type { InMemoryScimStore } from "./identity/scim/store.js";
import { registerIdentityLdapRoutes } from "./routes/identity-ldap.js";
import { registerIdentityMfaRoutes } from "./routes/identity-mfa.js";
import { registerIdentitySamlRoutes } from "./routes/identity-saml.js";
import { registerIdentityScimRoutes } from "./routes/identity-scim.js";
import { registerMemoryRoutes } from "./routes/memory.js";
import { registerMessageRoutes } from "./routes/messages.js";
import { registerMetricsRoutes } from "./routes/metrics.js";
import type { InMemoryOTelStore } from "./observability/otel/store.js";
import type { InMemorySiemStore } from "./observability/siem/store.js";
import { registerObservabilityRoutes } from "./routes/observability.js";
import type { PolicyRuleStore } from "./policy/store.js";
import { registerPolicyRoutes } from "./routes/policy.js";
import { registerRecoveryRoutes } from "./routes/recovery.js";
import { registerSecurityDlpRoutes } from "./routes/security-dlp.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerSkillRoutes } from "./routes/skills.js";
import { registerVaultRoutes } from "./routes/vault.js";
import { registerVoiceRoutes } from "./routes/voice.js";
import type { InMemoryDlpRuleStore } from "./security/dlp/store.js";
import type { ExecutionWorkerPool } from "./orchestration/worker-pool.js";
import { registerWorkflowRoutes } from "./routes/workflows.js";
import type { InMemoryWorkflowDebugStore } from "./workflow/debug-store.js";
import { registerWorkspaceRoutes } from "./routes/workspaces.js";
import type { SessionManager } from "./session/manager.js";
import type { ChannelSettingsStore } from "./settings/store.js";
import type { AppConfig } from "./types.js";
import type { VoiceEngine } from "./voice/engine.js";
import type { WorkspaceStore } from "./workspaces/store.js";

export interface GatewayRuntime {
  sessionManager: SessionManager;
  policyEngine: PolicyEngine;
  sandboxRunner: SandboxRunner;
  approvalStore: ApprovalStore;
  auditRetentionPolicyStore: InMemoryAuditRetentionPolicyStore;
  promptGuard: PromptGuard;
  outputFirewall: OutputFirewall;
  wsOriginValidator: WsOriginValidator;
  vaultService: VaultService;
  memoryManager: MemoryManager;
  semanticMemoryManager: SemanticMemoryManager;
  agentRuntime: AgentRuntime;
  auditLogger: AuditLogger;
  costManager: CostManager;
  recoveryService: RecoveryService;
  policyRuleStore: PolicyRuleStore;
  agentStore: AgentStore;
  settingsStore: ChannelSettingsStore;
  channelHealthStore: InMemoryChannelHealthStore;
  edgeNodeStore: InMemoryEdgeNodeStore;
  edgeOtaStore: InMemoryEdgeOtaStore;
  graphMemoryStore: InMemoryGraphMemoryStore;
  marketplaceStore: InMemoryMarketplaceStore;
  workflowDebugStore: InMemoryWorkflowDebugStore;
  voiceEngine: VoiceEngine;
  workspaceStore: WorkspaceStore;
  siemStore: InMemorySiemStore;
  otelStore: InMemoryOTelStore;
  dlpRuleStore: InMemoryDlpRuleStore;
  samlStore: InMemorySamlStore;
  scimStore: InMemoryScimStore;
  ldapStore: InMemoryLdapStore;
  mfaStore: InMemoryMfaStore;
  adminEvents: AdminEventBus;
  executionStreams: ExecutionStreamBus;
  executionPool: ExecutionWorkerPool;
}

export function registerApiRoutes(
  app: FastifyInstance,
  config: AppConfig,
  runtime: GatewayRuntime
): void {
  app.register(
    (api) => {
      registerHealthRoutes(api, config);
      registerMetricsRoutes(api, runtime.auditLogger, config.metricsInternalToken);
      registerMessageRoutes(api, config, runtime);
      registerAgentRoutes(api, config, runtime);
      registerAgentManagementRoutes(api, runtime.agentStore, runtime.adminEvents);
      registerApprovalRoutes(api, runtime.approvalStore, runtime.adminEvents);
      registerAuditRoutes(
        api,
        runtime.auditLogger,
        runtime.auditRetentionPolicyStore,
        runtime.adminEvents
      );
      registerMemoryRoutes(api, runtime.memoryManager, runtime.semanticMemoryManager);
      registerGraphMemoryRoutes(api, runtime.graphMemoryStore, runtime.adminEvents);
      registerCostRoutes(api, runtime.costManager);
      registerRecoveryRoutes(
        api,
        runtime.recoveryService,
        runtime.adminEvents,
        runtime.executionPool
      );
      registerSettingsRoutes(api, runtime.settingsStore);
      registerChannelRoutes(api, runtime.settingsStore, runtime.channelHealthStore);
      registerPolicyRoutes(api, runtime.policyRuleStore, runtime.adminEvents);
      registerSecurityDlpRoutes(api, runtime.dlpRuleStore, runtime.adminEvents);
      registerObservabilityRoutes(api, runtime.siemStore, runtime.otelStore, runtime.adminEvents);
      registerWorkflowRoutes(api, runtime.adminEvents, runtime.workflowDebugStore);
      registerMarketplaceRoutes(
        api,
        runtime.marketplaceStore,
        runtime.adminEvents,
        config.kycWebhookSecret
      );
      registerSkillRoutes(api, runtime.marketplaceStore, runtime.adminEvents);
      registerVaultRoutes(api, runtime.vaultService);
      registerWorkspaceRoutes(api, runtime.workspaceStore);
      registerEdgeRoutes(api, runtime.edgeNodeStore, runtime.edgeOtaStore, runtime.adminEvents);
      registerVoiceRoutes(
        api,
        runtime.voiceEngine,
        runtime.wsOriginValidator,
        runtime.adminEvents
      );
      registerIdentitySamlRoutes(api, runtime.samlStore, runtime.adminEvents);
      registerIdentityScimRoutes(api, runtime.scimStore, runtime.adminEvents);
      registerIdentityLdapRoutes(api, runtime.ldapStore, runtime.scimStore, runtime.adminEvents);
      registerIdentityMfaRoutes(api, runtime.mfaStore, runtime.adminEvents);
      registerAdminStreamRoute(api, runtime, runtime.adminEvents);
    },
    { prefix: "/api/v1" }
  );
}
