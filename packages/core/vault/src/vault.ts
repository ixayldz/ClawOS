import { createSecretRef } from "./reference.js";
import type { SecretRecord, SecretRef, VaultStore } from "./types.js";

export class VaultService {
  constructor(private readonly store: VaultStore) {}

  async putSecret(value: string, metadata?: Record<string, string>): Promise<SecretRef> {
    const snapshot = await this.store.readAll();
    const now = Date.now();
    const ref = createSecretRef();
    const record: SecretRecord = {
      value,
      createdAtMs: now,
      updatedAtMs: now,
      ...(metadata ? { metadata } : {})
    };

    snapshot[ref] = record;
    await this.store.writeAll(snapshot);
    return { ref };
  }

  async resolveSecret(ref: string): Promise<string | null> {
    const snapshot = await this.store.readAll();
    return snapshot[ref]?.value ?? null;
  }

  async removeSecret(ref: string): Promise<boolean> {
    const snapshot = await this.store.readAll();
    if (!snapshot[ref]) {
      return false;
    }

    delete snapshot[ref];
    await this.store.writeAll(snapshot);
    return true;
  }

  async listSecretRefs(): Promise<string[]> {
    const snapshot = await this.store.readAll();
    return Object.keys(snapshot).sort();
  }
}
