import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { decryptUtf8, encryptUtf8, type EncryptedPayload } from "./crypto/aes-gcm.js";
import type { VaultSnapshot, VaultStore } from "./types.js";

export class FileEncryptedVaultStore implements VaultStore {
  constructor(
    private readonly filePath: string,
    private readonly masterKey: string
  ) {}

  async readAll(): Promise<VaultSnapshot> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const encrypted = JSON.parse(raw) as EncryptedPayload;
      const decrypted = decryptUtf8(encrypted, this.masterKey);
      const snapshot = JSON.parse(decrypted) as VaultSnapshot;
      return snapshot;
    } catch (error) {
      if (isMissingFileError(error)) {
        return {};
      }

      throw error;
    }
  }

  async writeAll(snapshot: VaultSnapshot): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const plaintext = JSON.stringify(snapshot);
    const encrypted = encryptUtf8(plaintext, this.masterKey);
    await writeFile(this.filePath, JSON.stringify(encrypted), "utf8");
  }
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}
