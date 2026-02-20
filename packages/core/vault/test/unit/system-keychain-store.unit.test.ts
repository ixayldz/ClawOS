import { describe, expect, it } from "vitest";

import type { KeychainBackend } from "../../src/keychain/backend.js";
import { SystemKeychainVaultStore } from "../../src/system-keychain-store.js";
import type { VaultSnapshot, VaultStore } from "../../src/types.js";

class InMemoryBackend implements KeychainBackend {
  readonly name = "linux-secret-service" as const;
  private value: string | null = null;
  private readonly shouldFailWrite: boolean;

  constructor(options: { shouldFailWrite?: boolean } = {}) {
    this.shouldFailWrite = options.shouldFailWrite === true;
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async readSecret(_entryId: string): Promise<string | null> {
    return this.value;
  }

  async writeSecret(_entryId: string, value: string): Promise<void> {
    if (this.shouldFailWrite) {
      throw new Error("write failed");
    }
    this.value = value;
  }

  async deleteSecret(_entryId: string): Promise<void> {
    this.value = null;
  }
}

class InMemoryVaultStore implements VaultStore {
  snapshot: VaultSnapshot = {};

  async readAll(): Promise<VaultSnapshot> {
    return this.snapshot;
  }

  async writeAll(snapshot: VaultSnapshot): Promise<void> {
    this.snapshot = snapshot;
  }
}

describe("SystemKeychainVaultStore", () => {
  it("persists snapshot in keychain backend", async () => {
    const store = new SystemKeychainVaultStore({
      backend: new InMemoryBackend()
    });

    const snapshot: VaultSnapshot = {
      ref_test: {
        value: "top-secret",
        createdAtMs: 1,
        updatedAtMs: 1
      }
    };

    await store.writeAll(snapshot);
    await expect(store.readAll()).resolves.toEqual(snapshot);
  });

  it("falls back to file store when keychain write fails", async () => {
    const fallbackStore = new InMemoryVaultStore();
    const store = new SystemKeychainVaultStore({
      backend: new InMemoryBackend({
        shouldFailWrite: true
      }),
      fallbackStore
    });

    const snapshot: VaultSnapshot = {
      ref_fallback: {
        value: "fallback-secret",
        createdAtMs: 2,
        updatedAtMs: 2
      }
    };

    await store.writeAll(snapshot);
    expect(fallbackStore.snapshot).toEqual(snapshot);
  });
});
