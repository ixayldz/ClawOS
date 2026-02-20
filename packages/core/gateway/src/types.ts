export interface AppConfig {
  port: number;
  logLevel: string;
  serviceVersion: string;
  publicUrl: string;
  allowedOrigins: string[];
  wsAllowedOrigins: string[];
  jwtSecret: string;
  csrfSecret: string;
  kycWebhookSecret: string;
  blueBubblesWebhookSecret: string;
  whatsappWebhookSecret: string;
  slackWebhookSecret: string;
  telegramWebhookSecret: string;
  agentWebhookSecret: string;
  metricsInternalToken?: string;
  allowWorkspaceHeaderOverride: boolean;
  rateLimitPerMinute: number;
  policyApprovalThreshold: number;
  approvalTtlMinutes: number;
  workerPoolInitialWorkers: number;
  workerPoolMinWorkers: number;
  workerPoolMaxWorkers: number;
  workerPoolMaxQueueSize: number;
  workerPoolAutoscalingEnabled: boolean;
  workerPoolScaleUpQueueDepth: number;
  workerPoolScaleDownQueueDepth: number;
  workerPoolScaleStep: number;
  workerPoolScaleCooldownMs: number;
  sandboxIsolationMode: "process" | "container" | "wasm";
  sandboxContainerImage: string;
  sandboxContainerRuntime: "runc" | "runsc";
  sandboxContainerNetwork: "none" | "bridge";
  sandboxContainerFallbackToProcess: boolean;
  sandboxWasmFallbackToProcess: boolean;
  sandboxWasmMaxModuleBytes: number;
  promptGuardDenyThreshold: number;
  promptGuardApprovalThreshold: number;
  promptGuardHybridEnabled: boolean;
  promptGuardCanaryTokens: string[];
  promptGuardVersion: string;
  promptGuardPatternWeight: number;
  promptGuardLexicalWeight: number;
  promptGuardStructuralWeight: number;
  vaultStoreMode: "auto" | "keychain" | "file" | "hashicorp";
  vaultMasterKey: string;
  vaultDataFile: string;
  vaultKeychainServiceName: string;
  vaultKeychainAccountName: string;
  vaultKeychainEntryId: string;
  vaultDpapiStorageDir: string;
  vaultHashicorpAddress?: string;
  vaultHashicorpToken?: string;
  vaultHashicorpMountPath: string;
  vaultHashicorpSecretPath: string;
  vaultHashicorpNamespace?: string;
  vaultHashicorpTimeoutMs: number;
  memoryDataDir: string;
  memoryMaxEntries: number;
  memoryMaxChars: number;
  memoryMaxSummaryChars: number;
  budgetLimitUsd: number;
  budgetWarnPercent: number;
  budgetDegradePercent: number;
  budgetStopPercent: number;
  dbDialect: "sqlite" | "postgresql";
  sqliteFile: string;
  databaseUrl?: string;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

function parseNonNegativeInt(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < 0) {
    return fallback;
  }

  return parsed;
}

function parseFloatValue(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) {
    return fallback;
  }

  return parsed;
}

function parseThreshold(value: string | undefined, fallback: number): number {
  const parsed = parseFloatValue(value, fallback);
  if (parsed < 0 || parsed > 1) {
    return fallback;
  }

  return parsed;
}

function parseSandboxIsolationMode(value: string | undefined): "process" | "container" | "wasm" {
  if (value === "container") {
    return "container";
  }
  if (value === "wasm") {
    return "wasm";
  }
  return "process";
}

function parseSandboxRuntime(value: string | undefined): "runc" | "runsc" {
  return value === "runsc" ? "runsc" : "runc";
}

function parseSandboxNetwork(value: string | undefined): "none" | "bridge" {
  return value === "bridge" ? "bridge" : "none";
}

function parseOrigins(value: string | undefined): string[] {
  if (!value) {
    return ["http://localhost:3000"];
  }

  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (!value) {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }

  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }

  return fallback;
}

function parseCsv(value: string | undefined, fallback: string[]): string[] {
  if (!value) {
    return fallback;
  }

  const parsed = value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return parsed.length > 0 ? parsed : fallback;
}

function parseVaultStoreMode(value: string | undefined): "auto" | "keychain" | "file" | "hashicorp" {
  if (value === "file" || value === "keychain" || value === "auto" || value === "hashicorp") {
    return value;
  }

  return "auto";
}

function assertProductionSecret(name: string, value: string): void {
  const isWeak = value === "change-me" || value.startsWith("dev-") || value.length < 16;
  if (isWeak) {
    throw new Error(`${name} must be set to a strong secret when NODE_ENV=production`);
  }
}

export function buildConfig(): AppConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const dbDialect = process.env.DB_DIALECT === "postgresql" ? "postgresql" : "sqlite";
  const databaseUrl = process.env.DATABASE_URL;
  const allowedOrigins = parseOrigins(process.env.ALLOWED_ORIGINS);
  const wsAllowedOrigins = process.env.WS_ALLOWED_ORIGINS
    ? parseOrigins(process.env.WS_ALLOWED_ORIGINS)
    : allowedOrigins;
  const promptGuardDenyThreshold = parseThreshold(process.env.PROMPT_GUARD_DENY_THRESHOLD, 0.85);
  const promptGuardApprovalThreshold = Math.min(
    parseThreshold(process.env.PROMPT_GUARD_APPROVAL_THRESHOLD, 0.6),
    promptGuardDenyThreshold
  );
  const promptGuardHybridEnabled = parseBoolean(process.env.PROMPT_GUARD_HYBRID_ENABLED, true);
  const promptGuardCanaryTokens = parseCsv(process.env.PROMPT_GUARD_CANARY_TOKENS, [
    "__clawos_canary__",
    "<clawos:canary>"
  ]);
  const promptGuardVersion = process.env.PROMPT_GUARD_VERSION ?? "v1-hybrid";
  const promptGuardPatternWeight = parseFloatValue(process.env.PROMPT_GUARD_PATTERN_WEIGHT, 0.75);
  const promptGuardLexicalWeight = parseFloatValue(process.env.PROMPT_GUARD_LEXICAL_WEIGHT, 0.15);
  const promptGuardStructuralWeight = parseFloatValue(
    process.env.PROMPT_GUARD_STRUCTURAL_WEIGHT,
    0.1
  );
  const vaultStoreMode = parseVaultStoreMode(process.env.VAULT_STORE_MODE);
  const jwtSecret = process.env.JWT_SECRET ?? "change-me";
  const csrfSecret = process.env.CSRF_SECRET ?? "change-me";
  const kycWebhookSecret = process.env.KYC_WEBHOOK_SECRET ?? "change-me";
  const blueBubblesWebhookSecret = process.env.BLUEBUBBLES_WEBHOOK_SECRET ?? "change-me";
  const whatsappWebhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET ?? "change-me";
  const slackWebhookSecret = process.env.SLACK_WEBHOOK_SECRET ?? "change-me";
  const telegramWebhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "change-me";
  const agentWebhookSecret = process.env.AGENT_WEBHOOK_SECRET ?? "change-me";
  const vaultMasterKey = process.env.VAULT_MASTER_KEY ?? "dev-vault-master-key-change-me";
  const metricsInternalToken = process.env.METRICS_INTERNAL_TOKEN;

  if (isProduction) {
    assertProductionSecret("JWT_SECRET", jwtSecret);
    assertProductionSecret("CSRF_SECRET", csrfSecret);
    assertProductionSecret("KYC_WEBHOOK_SECRET", kycWebhookSecret);
    assertProductionSecret("BLUEBUBBLES_WEBHOOK_SECRET", blueBubblesWebhookSecret);
    assertProductionSecret("WHATSAPP_WEBHOOK_SECRET", whatsappWebhookSecret);
    assertProductionSecret("SLACK_WEBHOOK_SECRET", slackWebhookSecret);
    assertProductionSecret("TELEGRAM_WEBHOOK_SECRET", telegramWebhookSecret);
    assertProductionSecret("AGENT_WEBHOOK_SECRET", agentWebhookSecret);
    assertProductionSecret("VAULT_MASTER_KEY", vaultMasterKey);
    if (!metricsInternalToken || metricsInternalToken.length < 16) {
      throw new Error("METRICS_INTERNAL_TOKEN must be set when NODE_ENV=production");
    }
  }

  return {
    port: parsePort(process.env.PORT, 18789),
    logLevel: process.env.LOG_LEVEL ?? "info",
    serviceVersion: process.env.APP_VERSION ?? "0.1.0",
    publicUrl: process.env.PUBLIC_URL ?? "http://localhost:18789",
    allowedOrigins,
    wsAllowedOrigins,
    jwtSecret,
    csrfSecret,
    kycWebhookSecret,
    blueBubblesWebhookSecret,
    whatsappWebhookSecret,
    slackWebhookSecret,
    telegramWebhookSecret,
    agentWebhookSecret,
    ...(metricsInternalToken ? { metricsInternalToken } : {}),
    allowWorkspaceHeaderOverride: parseBoolean(process.env.ALLOW_WORKSPACE_HEADER_OVERRIDE, false),
    rateLimitPerMinute: parsePositiveInt(process.env.RATE_LIMIT_PER_MINUTE, 30),
    policyApprovalThreshold: parseFloatValue(process.env.POLICY_APPROVAL_THRESHOLD, 0.75),
    approvalTtlMinutes: parsePositiveInt(process.env.APPROVAL_TTL_MINUTES, 30),
    workerPoolInitialWorkers: parsePositiveInt(process.env.WORKER_POOL_INITIAL_WORKERS, 2),
    workerPoolMinWorkers: parsePositiveInt(process.env.WORKER_POOL_MIN_WORKERS, 1),
    workerPoolMaxWorkers: parsePositiveInt(process.env.WORKER_POOL_MAX_WORKERS, 8),
    workerPoolMaxQueueSize: parsePositiveInt(process.env.WORKER_POOL_MAX_QUEUE_SIZE, 256),
    workerPoolAutoscalingEnabled: parseBoolean(process.env.WORKER_POOL_AUTOSCALING_ENABLED, true),
    workerPoolScaleUpQueueDepth: parsePositiveInt(process.env.WORKER_POOL_SCALE_UP_QUEUE_DEPTH, 4),
    workerPoolScaleDownQueueDepth: parseNonNegativeInt(
      process.env.WORKER_POOL_SCALE_DOWN_QUEUE_DEPTH,
      1
    ),
    workerPoolScaleStep: parsePositiveInt(process.env.WORKER_POOL_SCALE_STEP, 1),
    workerPoolScaleCooldownMs: parseNonNegativeInt(process.env.WORKER_POOL_SCALE_COOLDOWN_MS, 500),
    sandboxIsolationMode: parseSandboxIsolationMode(process.env.SANDBOX_ISOLATION_MODE),
    sandboxContainerImage: process.env.SANDBOX_CONTAINER_IMAGE ?? "node:20-alpine",
    sandboxContainerRuntime: parseSandboxRuntime(process.env.SANDBOX_CONTAINER_RUNTIME),
    sandboxContainerNetwork: parseSandboxNetwork(process.env.SANDBOX_CONTAINER_NETWORK),
    sandboxContainerFallbackToProcess: parseBoolean(
      process.env.SANDBOX_CONTAINER_FALLBACK_TO_PROCESS,
      true
    ),
    sandboxWasmFallbackToProcess: parseBoolean(
      process.env.SANDBOX_WASM_FALLBACK_TO_PROCESS,
      true
    ),
    sandboxWasmMaxModuleBytes: parsePositiveInt(process.env.SANDBOX_WASM_MAX_MODULE_BYTES, 2097152),
    promptGuardDenyThreshold,
    promptGuardApprovalThreshold,
    promptGuardHybridEnabled,
    promptGuardCanaryTokens,
    promptGuardVersion,
    promptGuardPatternWeight,
    promptGuardLexicalWeight,
    promptGuardStructuralWeight,
    vaultStoreMode,
    vaultMasterKey,
    vaultDataFile: process.env.VAULT_DATA_FILE ?? "./data/vault.enc.json",
    vaultKeychainServiceName: process.env.VAULT_KEYCHAIN_SERVICE_NAME ?? "clawos.vault",
    vaultKeychainAccountName: process.env.VAULT_KEYCHAIN_ACCOUNT_NAME ?? "default",
    vaultKeychainEntryId: process.env.VAULT_KEYCHAIN_ENTRY_ID ?? "vault-snapshot-v1",
    vaultDpapiStorageDir: process.env.VAULT_DPAPI_STORAGE_DIR ?? "./data/vault.dpapi",
    ...(process.env.VAULT_HASHICORP_ADDR
      ? { vaultHashicorpAddress: process.env.VAULT_HASHICORP_ADDR }
      : {}),
    ...(process.env.VAULT_HASHICORP_TOKEN
      ? { vaultHashicorpToken: process.env.VAULT_HASHICORP_TOKEN }
      : {}),
    vaultHashicorpMountPath: process.env.VAULT_HASHICORP_MOUNT_PATH ?? "secret",
    vaultHashicorpSecretPath: process.env.VAULT_HASHICORP_SECRET_PATH ?? "clawos/snapshot",
    ...(process.env.VAULT_HASHICORP_NAMESPACE
      ? { vaultHashicorpNamespace: process.env.VAULT_HASHICORP_NAMESPACE }
      : {}),
    vaultHashicorpTimeoutMs: parsePositiveInt(process.env.VAULT_HASHICORP_TIMEOUT_MS, 5000),
    memoryDataDir: process.env.MEMORY_DATA_DIR ?? "./data/memory",
    memoryMaxEntries: parsePositiveInt(process.env.MEMORY_MAX_ENTRIES, 40),
    memoryMaxChars: parsePositiveInt(process.env.MEMORY_MAX_CHARS, 8000),
    memoryMaxSummaryChars: parsePositiveInt(process.env.MEMORY_MAX_SUMMARY_CHARS, 2000),
    budgetLimitUsd: parseFloatValue(process.env.BUDGET_LIMIT_USD, 500),
    budgetWarnPercent: parseFloatValue(process.env.BUDGET_WARN_PERCENT, 80),
    budgetDegradePercent: parseFloatValue(process.env.BUDGET_DEGRADE_PERCENT, 95),
    budgetStopPercent: parseFloatValue(process.env.BUDGET_STOP_PERCENT, 100),
    dbDialect,
    sqliteFile: process.env.SQLITE_FILE ?? "./data/clawos.db",
    ...(databaseUrl ? { databaseUrl } : {})
  };
}
