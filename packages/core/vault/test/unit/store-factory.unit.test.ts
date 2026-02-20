import { describe, expect, it } from "vitest";

import { FileEncryptedVaultStore } from "../../src/encrypted-store.js";
import { HashicorpVaultStore } from "../../src/hashicorp-store.js";
import type { KeychainBackend } from "../../src/keychain/backend.js";
import { createVaultStore, VaultStoreFactoryError } from "../../src/store-factory.js";
import { SystemKeychainVaultStore } from "../../src/system-keychain-store.js";

class StubKeychainBackend implements KeychainBackend {
  readonly name = "macos-keychain" as const;
  private readonly available: boolean;
  private value: string | null = null;

  constructor(available: boolean) {
    this.available = available;
  }

  async isAvailable(): Promise<boolean> {
    return this.available;
  }

  async readSecret(_entryId: string): Promise<string | null> {
    return this.value;
  }

  async writeSecret(_entryId: string, value: string): Promise<void> {
    this.value = value;
  }

  async deleteSecret(_entryId: string): Promise<void> {
    this.value = null;
  }
}

describe("createVaultStore", () => {
  it("returns file store when mode is file", async () => {
    const store = await createVaultStore({
      mode: "file",
      filePath: "./data/unit.vault.enc.json",
      masterKey: "master-key"
    });

    expect(store).toBeInstanceOf(FileEncryptedVaultStore);
  });

  it("throws when keychain mode is forced but backend is unavailable", async () => {
    await expect(
      createVaultStore({
        mode: "keychain",
        filePath: "./data/unit.vault.enc.json",
        masterKey: "master-key",
        keychainBackend: new StubKeychainBackend(false)
      })
    ).rejects.toBeInstanceOf(VaultStoreFactoryError);
  });

  it("falls back to file store in auto mode when backend is unavailable", async () => {
    const store = await createVaultStore({
      mode: "auto",
      filePath: "./data/unit.vault.enc.json",
      masterKey: "master-key",
      keychainBackend: new StubKeychainBackend(false)
    });

    expect(store).toBeInstanceOf(FileEncryptedVaultStore);
  });

  it("uses keychain store in auto mode when backend is available", async () => {
    const store = await createVaultStore({
      mode: "auto",
      filePath: "./data/unit.vault.enc.json",
      masterKey: "master-key",
      keychainBackend: new StubKeychainBackend(true)
    });

    expect(store).toBeInstanceOf(SystemKeychainVaultStore);
  });

  it("returns hashicorp store when hashicorp mode is configured", async () => {
    const store = await createVaultStore({
      mode: "hashicorp",
      filePath: "./data/unit.vault.enc.json",
      masterKey: "master-key",
      hashicorpAddress: "https://vault.example.com",
      hashicorpToken: "test-token"
    });

    expect(store).toBeInstanceOf(HashicorpVaultStore);
  });

  it("throws when hashicorp mode misses required credentials", async () => {
    await expect(
      createVaultStore({
        mode: "hashicorp",
        filePath: "./data/unit.vault.enc.json",
        masterKey: "master-key",
        hashicorpAddress: "https://vault.example.com"
      })
    ).rejects.toBeInstanceOf(VaultStoreFactoryError);
  });
});
