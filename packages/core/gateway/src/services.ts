/**
 * Service factory — creates stateless / ephemeral service instances
 * from config and store references. Separated from store creation
 * so services can be swapped / mocked independently.
 */

import { AgentRuntime } from "@clawos/agent";
import { AuditLogger } from "@clawos/audit";
import { PolicyEngine } from "@clawos/policy-engine";
import { SandboxRunner } from "@clawos/sandbox";
import { OutputFirewall, PromptGuard, WsOriginValidator } from "@clawos/security";
import { createVaultStore, VaultService } from "@clawos/vault";

import { CostManager } from "./cost/manager.js";
import { buildRateLimiterConfig } from "./rate-limiter/config.js";
import { InMemoryTokenBucketLimiter } from "./rate-limiter/limiter.js";
import { SessionManager } from "./session/manager.js";
import { AdminEventBus } from "./realtime/admin-event-bus.js";
import { ExecutionStreamBus } from "./realtime/execution-stream-bus.js";
import { ExecutionWorkerPool } from "./orchestration/worker-pool.js";
import { VoiceEngine } from "./voice/engine.js";
import type { AppConfig } from "./types.js";
import type { AppStores } from "./stores.js";

export interface AppServices {
    sessionManager: SessionManager;
    policyEngine: PolicyEngine;
    sandboxRunner: SandboxRunner;
    promptGuard: PromptGuard;
    outputFirewall: OutputFirewall;
    wsOriginValidator: WsOriginValidator;
    vaultService: VaultService;
    agentRuntime: AgentRuntime;
    auditLogger: AuditLogger;
    costManager: CostManager;
    rateLimiter: InMemoryTokenBucketLimiter;
    voiceEngine: VoiceEngine;
    adminEvents: AdminEventBus;
    executionStreams: ExecutionStreamBus;
    executionPool: ExecutionWorkerPool;
}

export async function buildServices(config: AppConfig, stores: AppStores): Promise<AppServices> {
    const sessionManager = new SessionManager(stores.sessionStore);
    const policyEngine = new PolicyEngine({
        approvalThreshold: config.policyApprovalThreshold
    });
    const sandboxRunner = new SandboxRunner(undefined, {
        isolationMode: config.sandboxIsolationMode,
        container: {
            image: config.sandboxContainerImage,
            runtime: config.sandboxContainerRuntime,
            network: config.sandboxContainerNetwork,
            fallbackToProcess: config.sandboxContainerFallbackToProcess
        },
        wasm: {
            fallbackToProcess: config.sandboxWasmFallbackToProcess,
            maxModuleBytes: config.sandboxWasmMaxModuleBytes
        }
    });
    const promptGuard = new PromptGuard({
        denyThreshold: config.promptGuardDenyThreshold,
        approvalThreshold: config.promptGuardApprovalThreshold,
        hybridEnabled: config.promptGuardHybridEnabled,
        canaryTokens: config.promptGuardCanaryTokens,
        version: config.promptGuardVersion,
        featureWeights: {
            pattern: config.promptGuardPatternWeight,
            lexical: config.promptGuardLexicalWeight,
            structural: config.promptGuardStructuralWeight
        }
    });
    const outputFirewall = new OutputFirewall();
    const wsOriginValidator = new WsOriginValidator(config.wsAllowedOrigins);
    const vaultStore = await createVaultStore({
        mode: config.vaultStoreMode,
        filePath: config.vaultDataFile,
        masterKey: config.vaultMasterKey,
        keychainServiceName: config.vaultKeychainServiceName,
        keychainAccountName: config.vaultKeychainAccountName,
        keychainEntryId: config.vaultKeychainEntryId,
        windowsDpapiStorageDir: config.vaultDpapiStorageDir,
        ...(config.vaultHashicorpAddress
            ? { hashicorpAddress: config.vaultHashicorpAddress }
            : {}),
        ...(config.vaultHashicorpToken
            ? { hashicorpToken: config.vaultHashicorpToken }
            : {}),
        hashicorpMountPath: config.vaultHashicorpMountPath,
        hashicorpSecretPath: config.vaultHashicorpSecretPath,
        ...(config.vaultHashicorpNamespace
            ? { hashicorpNamespace: config.vaultHashicorpNamespace }
            : {}),
        hashicorpTimeoutMs: config.vaultHashicorpTimeoutMs
    });
    const vaultService = new VaultService(vaultStore);
    const agentRuntime = new AgentRuntime();
    const auditLogger = new AuditLogger({
        retentionDays: "unlimited"
    });
    const costManager = new CostManager(auditLogger, {
        budgetLimitUsd: config.budgetLimitUsd,
        warnPercent: config.budgetWarnPercent,
        degradePercent: config.budgetDegradePercent,
        stopPercent: config.budgetStopPercent
    });
    const rateLimiter = new InMemoryTokenBucketLimiter(buildRateLimiterConfig(config));
    const voiceEngine = new VoiceEngine();
    const adminEvents = new AdminEventBus();
    const executionStreams = new ExecutionStreamBus();
    const executionPool = new ExecutionWorkerPool({
        initialWorkers: config.workerPoolInitialWorkers,
        minWorkers: config.workerPoolMinWorkers,
        maxWorkers: config.workerPoolMaxWorkers,
        maxQueueSize: config.workerPoolMaxQueueSize,
        autoscalingEnabled: config.workerPoolAutoscalingEnabled,
        scaleUpAtQueueDepth: config.workerPoolScaleUpQueueDepth,
        scaleDownAtQueueDepth: config.workerPoolScaleDownQueueDepth,
        scaleStep: config.workerPoolScaleStep,
        scaleCooldownMs: config.workerPoolScaleCooldownMs
    });

    return {
        sessionManager,
        policyEngine,
        sandboxRunner,
        promptGuard,
        outputFirewall,
        wsOriginValidator,
        vaultService,
        agentRuntime,
        auditLogger,
        costManager,
        rateLimiter,
        voiceEngine,
        adminEvents,
        executionStreams,
        executionPool
    };
}
