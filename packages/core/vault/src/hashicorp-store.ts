import type { SecretRecord, VaultSnapshot, VaultStore } from "./types.js";

interface HashicorpVaultReadResponse {
  data?: {
    data?: Record<string, unknown>;
  };
}

interface HashicorpVaultWriteResponse {
  data?: Record<string, unknown>;
}

export interface HashicorpVaultStoreOptions {
  address: string;
  token: string;
  mountPath?: string;
  secretPath?: string;
  namespace?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class HashicorpVaultStoreError extends Error {
  readonly code = "hashicorp_vault_store_error";

  constructor(message: string) {
    super(message);
    this.name = "HashicorpVaultStoreError";
  }
}

const DEFAULT_MOUNT_PATH = "secret";
const DEFAULT_SECRET_PATH = "clawos/snapshot";
const DEFAULT_TIMEOUT_MS = 5000;

function trimEdgeSlashes(value: string): string {
  return value.replace(/^\/+|\/+$/g, "");
}

function encodePathSegments(input: string): string {
  return trimEdgeSlashes(input)
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function normalizeAddress(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new HashicorpVaultStoreError("HashiCorp Vault address is required");
  }

  return trimmed.replace(/\/+$/, "");
}

function isSecretRecord(value: unknown): value is SecretRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Partial<SecretRecord>;
  if (typeof candidate.value !== "string") {
    return false;
  }
  if (typeof candidate.createdAtMs !== "number" || !Number.isFinite(candidate.createdAtMs)) {
    return false;
  }
  if (typeof candidate.updatedAtMs !== "number" || !Number.isFinite(candidate.updatedAtMs)) {
    return false;
  }
  if (candidate.metadata !== undefined) {
    if (!candidate.metadata || typeof candidate.metadata !== "object" || Array.isArray(candidate.metadata)) {
      return false;
    }
    for (const metadataValue of Object.values(candidate.metadata)) {
      if (typeof metadataValue !== "string") {
        return false;
      }
    }
  }

  return true;
}

function toSnapshot(input: unknown): VaultSnapshot {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  const snapshot: VaultSnapshot = {};
  for (const [key, value] of Object.entries(input)) {
    if (isSecretRecord(value)) {
      snapshot[key] = {
        value: value.value,
        createdAtMs: value.createdAtMs,
        updatedAtMs: value.updatedAtMs,
        ...(value.metadata ? { metadata: { ...value.metadata } } : {})
      };
    }
  }

  return snapshot;
}

function copySnapshot(input: VaultSnapshot): VaultSnapshot {
  const output: VaultSnapshot = {};
  for (const [key, value] of Object.entries(input)) {
    output[key] = {
      value: value.value,
      createdAtMs: value.createdAtMs,
      updatedAtMs: value.updatedAtMs,
      ...(value.metadata ? { metadata: { ...value.metadata } } : {})
    };
  }

  return output;
}

export class HashicorpVaultStore implements VaultStore {
  private readonly address: string;
  private readonly token: string;
  private readonly mountPath: string;
  private readonly secretPath: string;
  private readonly namespace: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HashicorpVaultStoreOptions) {
    this.address = normalizeAddress(options.address);
    this.token = options.token.trim();
    if (this.token.length === 0) {
      throw new HashicorpVaultStoreError("HashiCorp Vault token is required");
    }

    this.mountPath = encodePathSegments(options.mountPath ?? DEFAULT_MOUNT_PATH);
    this.secretPath = encodePathSegments(options.secretPath ?? DEFAULT_SECRET_PATH);
    this.namespace = options.namespace?.trim();
    this.timeoutMs = Math.max(1000, Math.floor(options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async readAll(): Promise<VaultSnapshot> {
    const response = await this.request("GET");
    if (response.status === 404) {
      return {};
    }
    if (!response.ok) {
      const reason = await response.text();
      throw new HashicorpVaultStoreError(
        `Failed to read HashiCorp Vault snapshot (${response.status}): ${reason || "unknown error"}`
      );
    }

    const body = (await response.json()) as HashicorpVaultReadResponse;
    const data = body.data?.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return {};
    }

    if ("snapshot" in data) {
      return toSnapshot((data as { snapshot?: unknown }).snapshot);
    }

    return toSnapshot(data);
  }

  async writeAll(snapshot: VaultSnapshot): Promise<void> {
    const response = await this.request(
      "POST",
      JSON.stringify({
        data: {
          snapshot: copySnapshot(snapshot)
        }
      })
    );
    if (!response.ok) {
      const reason = await response.text();
      throw new HashicorpVaultStoreError(
        `Failed to write HashiCorp Vault snapshot (${response.status}): ${reason || "unknown error"}`
      );
    }

    if (response.status === 204) {
      return;
    }

    await response.json().catch(() => {
      // HashiCorp Vault may return empty body for some deployments.
      return {} as HashicorpVaultWriteResponse;
    });
  }

  private async request(method: "GET" | "POST", body?: string): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      const response = await this.fetchImpl(this.buildDataUrl(), {
        method,
        headers: {
          "x-vault-token": this.token,
          "content-type": "application/json",
          ...(this.namespace ? { "x-vault-namespace": this.namespace } : {})
        },
        ...(body ? { body } : {}),
        signal: controller.signal
      });
      return response;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new HashicorpVaultStoreError("HashiCorp Vault request timed out");
      }
      throw new HashicorpVaultStoreError(
        `HashiCorp Vault request failed: ${error instanceof Error ? error.message : "unknown error"}`
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private buildDataUrl(): string {
    return `${this.address}/v1/${this.mountPath}/data/${this.secretPath}`;
  }
}
