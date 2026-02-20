import { describe, expect, it } from "vitest";

import { decryptUtf8, encryptUtf8 } from "../../src/crypto/aes-gcm.js";

describe("AES-GCM helpers", () => {
  it("encrypts and decrypts payload", () => {
    const encrypted = encryptUtf8("top-secret-value", "master-key-123");
    const decrypted = decryptUtf8(encrypted, "master-key-123");
    expect(decrypted).toBe("top-secret-value");
  });

  it("fails decryption with wrong key", () => {
    const encrypted = encryptUtf8("top-secret-value", "master-key-123");
    expect(() => decryptUtf8(encrypted, "wrong-key")).toThrow();
  });
});
