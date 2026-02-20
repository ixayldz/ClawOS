import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { FileEncryptedVaultStore } from "../../src/encrypted-store.js";
import { redactSensitiveText, redactSensitiveValue } from "../../src/redaction.js";
import { VaultService } from "../../src/vault.js";

const createdDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    createdDirs.splice(0, createdDirs.length).map((path) => rm(path, { recursive: true, force: true }))
  );
});

async function createService() {
  const tempDir = await mkdtemp(join(tmpdir(), "clawos-vault-"));
  createdDirs.push(tempDir);
  const filePath = join(tempDir, "vault.enc.json");
  const store = new FileEncryptedVaultStore(filePath, "vault-master-key");
  const service = new VaultService(store);

  return {
    service,
    filePath
  };
}

describe("VaultService", () => {
  it("stores and resolves secret by reference", async () => {
    const { service } = await createService();

    const created = await service.putSecret("Bearer verysecretvalue", {
      provider: "test"
    });

    const value = await service.resolveSecret(created.ref);
    expect(value).toBe("Bearer verysecretvalue");
  });

  it("persists encrypted payload to disk", async () => {
    const { service, filePath } = await createService();
    await service.putSecret("sk-super-secret-token");

    const raw = await readFile(filePath, "utf8");
    expect(raw).not.toContain("sk-super-secret-token");
  });

  it("redacts sensitive strings", async () => {
    expect(redactSensitiveText("Authorization: Bearer ABCD1234EFGH5678")).toContain("***");

    const redactedObject = redactSensitiveValue({
      token: "sk-test_secret_abc123456789",
      nested: {
        auth: "Bearer long_token_value_1234567890"
      }
    });

    expect(redactedObject).toEqual({
      token: "***",
      nested: {
        auth: "***"
      }
    });
  });
});
