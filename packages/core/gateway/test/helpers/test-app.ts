import type { Role } from "@clawos/shared-types";

import { createApp } from "../../src/app.js";
import type { AppConfig } from "../../src/types.js";

export function buildTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const memorySuffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  return {
    port: 18789,
    logLevel: "silent",
    serviceVersion: "test",
    publicUrl: "http://localhost:18789",
    allowedOrigins: ["http://localhost:3000"],
    wsAllowedOrigins: ["http://localhost:3000"],
    jwtSecret: "test-jwt-secret",
    csrfSecret: "test-csrf-secret",
    kycWebhookSecret: "test-kyc-secret",
    blueBubblesWebhookSecret: "test-bluebubbles-secret",
    whatsappWebhookSecret: "test-whatsapp-secret",
    slackWebhookSecret: "test-slack-secret",
    telegramWebhookSecret: "test-telegram-secret",
    agentWebhookSecret: "test-agent-secret",
    metricsInternalToken: "test-metrics-token",
    allowWorkspaceHeaderOverride: false,
    rateLimitPerMinute: 500,
    policyApprovalThreshold: 0.75,
    approvalTtlMinutes: 30,
    workerPoolInitialWorkers: 2,
    workerPoolMinWorkers: 1,
    workerPoolMaxWorkers: 8,
    workerPoolMaxQueueSize: 256,
    workerPoolAutoscalingEnabled: true,
    workerPoolScaleUpQueueDepth: 4,
    workerPoolScaleDownQueueDepth: 1,
    workerPoolScaleStep: 1,
    workerPoolScaleCooldownMs: 500,
    sandboxIsolationMode: "process",
    sandboxContainerImage: "node:20-alpine",
    sandboxContainerRuntime: "runsc",
    sandboxContainerNetwork: "none",
    sandboxContainerFallbackToProcess: true,
    sandboxWasmFallbackToProcess: true,
    sandboxWasmMaxModuleBytes: 2097152,
    promptGuardDenyThreshold: 0.85,
    promptGuardApprovalThreshold: 0.6,
    promptGuardHybridEnabled: true,
    promptGuardCanaryTokens: ["__clawos_canary__", "<clawos:canary>"],
    promptGuardVersion: "v1-hybrid",
    promptGuardPatternWeight: 0.75,
    promptGuardLexicalWeight: 0.15,
    promptGuardStructuralWeight: 0.1,
    vaultStoreMode: "file",
    vaultMasterKey: "test-vault-master-key",
    vaultDataFile: "./data/test.vault.enc.json",
    vaultKeychainServiceName: "clawos.vault.test",
    vaultKeychainAccountName: "default",
    vaultKeychainEntryId: "vault-snapshot-v1",
    vaultDpapiStorageDir: "./data/test.vault.dpapi",
    vaultHashicorpAddress: "https://vault.test.local",
    vaultHashicorpToken: "test-hashicorp-token",
    vaultHashicorpMountPath: "secret",
    vaultHashicorpSecretPath: "clawos/snapshot",
    vaultHashicorpTimeoutMs: 5000,
    memoryDataDir: `./data/test.memory.${memorySuffix}`,
    memoryMaxEntries: 40,
    memoryMaxChars: 8000,
    memoryMaxSummaryChars: 2000,
    budgetLimitUsd: 500,
    budgetWarnPercent: 80,
    budgetDegradePercent: 95,
    budgetStopPercent: 100,
    dbDialect: "sqlite",
    sqliteFile: "./data/test.db",
    ...overrides
  };
}

export async function createTestApp(configOverrides: Partial<AppConfig> = {}) {
  const config = buildTestConfig(configOverrides);
  const app = await createApp(config);
  await app.ready();

  return {
    app,
    config
  };
}

export function createAuthHeader(
  app: Awaited<ReturnType<typeof createApp>>,
  role: Role = "operator",
  options: {
    sub?: string;
    workspaceId?: string;
  } = {}
) {
  const sub = options.sub ?? "user-test";
  const token = app.jwt.sign({
    sub,
    role,
    workspaceId: options.workspaceId ?? `default-${sub}`
  });

  return `Bearer ${token}`;
}
