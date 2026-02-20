import { describe, expect, it } from "vitest";

import { HashicorpVaultStore } from "../../src/hashicorp-store.js";

describe("HashicorpVaultStore", () => {
  it("returns empty snapshot on 404", async () => {
    const store = new HashicorpVaultStore({
      address: "https://vault.example.com",
      token: "test-token",
      fetchImpl: async () =>
        new Response("{}", {
          status: 404,
          headers: {
            "content-type": "application/json"
          }
        })
    });

    const snapshot = await store.readAll();
    expect(snapshot).toEqual({});
  });

  it("reads snapshot from kv-v2 data payload", async () => {
    const now = Date.now();
    const store = new HashicorpVaultStore({
      address: "https://vault.example.com",
      token: "test-token",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: {
              data: {
                snapshot: {
                  secret_1: {
                    value: "abc",
                    createdAtMs: now,
                    updatedAtMs: now
                  }
                }
              }
            }
          }),
          {
            status: 200,
            headers: {
              "content-type": "application/json"
            }
          }
        )
    });

    const snapshot = await store.readAll();
    expect(snapshot.secret_1?.value).toBe("abc");
  });

  it("writes snapshot using kv-v2 payload and headers", async () => {
    let capturedUrl = "";
    let capturedMethod = "";
    let capturedBody = "";
    let capturedNamespace = "";

    const store = new HashicorpVaultStore({
      address: "https://vault.example.com/",
      token: "test-token",
      mountPath: "secret",
      secretPath: "clawos/snapshot",
      namespace: "platform/enterprise",
      fetchImpl: async (input, init) => {
        capturedUrl = String(input);
        capturedMethod = String(init?.method);
        capturedBody = String(init?.body ?? "");
        const headers = new Headers(init?.headers);
        capturedNamespace = headers.get("x-vault-namespace") ?? "";
        return new Response(
          JSON.stringify({
            data: {}
          }),
          {
            status: 200,
            headers: {
              "content-type": "application/json"
            }
          }
        );
      }
    });

    await store.writeAll({
      secret_1: {
        value: "abc",
        createdAtMs: 1,
        updatedAtMs: 2
      }
    });

    expect(capturedUrl).toBe("https://vault.example.com/v1/secret/data/clawos/snapshot");
    expect(capturedMethod).toBe("POST");
    expect(capturedNamespace).toBe("platform/enterprise");
    expect(capturedBody).toContain("\"snapshot\"");
    expect(capturedBody).toContain("\"secret_1\"");
  });
});
