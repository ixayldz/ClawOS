import type { KeychainBackend } from "./keychain/backend.js";
import type { VaultSnapshot, VaultStore } from "./types.js";

const DEFAULT_ENTRY_ID = "vault-snapshot-v1";

export interface SystemKeychainVaultStoreOptions {
  backend: KeychainBackend;
  entryId?: string;
  fallbackStore?: VaultStore;
}

export class SystemKeychainVaultStore implements VaultStore {
  private readonly backend: KeychainBackend;
  private readonly entryId: string;
  private readonly fallbackStore: VaultStore | undefined;

  constructor(options: SystemKeychainVaultStoreOptions) {
    this.backend = options.backend;
    this.entryId = options.entryId ?? DEFAULT_ENTRY_ID;
    this.fallbackStore = options.fallbackStore;
  }

  async readAll(): Promise<VaultSnapshot> {
    try {
      const raw = await this.backend.readSecret(this.entryId);
      if (!raw) {
        if (this.fallbackStore) {
          return this.fallbackStore.readAll();
        }
        return {};
      }

      const parsed = JSON.parse(raw) as unknown;
      if (!isVaultSnapshot(parsed)) {
        throw new Error("Stored keychain payload is not a valid vault snapshot");
      }
      return parsed;
    } catch (error) {
      if (!this.fallbackStore) {
        throw error;
      }

      return this.fallbackStore.readAll();
    }
  }

  async writeAll(snapshot: VaultSnapshot): Promise<void> {
    const payload = JSON.stringify(snapshot);
    try {
      await this.backend.writeSecret(this.entryId, payload);
    } catch (error) {
      if (!this.fallbackStore) {
        throw error;
      }

      await this.fallbackStore.writeAll(snapshot);
    }
  }
}

function isVaultSnapshot(value: unknown): value is VaultSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  for (const record of Object.values(value as Record<string, unknown>)) {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      return false;
    }

    const candidate = record as Record<string, unknown>;
    if (typeof candidate.value !== "string") {
      return false;
    }
    if (typeof candidate.createdAtMs !== "number") {
      return false;
    }
    if (typeof candidate.updatedAtMs !== "number") {
      return false;
    }
    if (
      "metadata" in candidate &&
      candidate.metadata !== undefined &&
      !isStringMap(candidate.metadata)
    ) {
      return false;
    }
  }

  return true;
}

function isStringMap(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.values(value as Record<string, unknown>).every((item) => typeof item === "string");
}

