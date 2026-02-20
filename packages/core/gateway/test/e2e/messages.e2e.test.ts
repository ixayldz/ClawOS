import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAuthHeader, createTestApp } from "../helpers/test-app.js";

describe("message flow e2e", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let csrfSecret: string;
  let authHeader: string;

  beforeAll(async () => {
    const setup = await createTestApp();
    app = setup.app;
    csrfSecret = setup.config.csrfSecret;
    authHeader = createAuthHeader(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it("keeps session continuity between consecutive messages", async () => {
    const firstResponse = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "First"
      }
    });

    expect(firstResponse.statusCode).toBe(202);
    const firstPayload = firstResponse.json();
    expect(firstPayload.policyAction).toBe("allow");
    expect(firstPayload.sessionId).toBeTypeOf("string");

    const secondResponse = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Second",
        sessionId: firstPayload.sessionId
      }
    });

    expect(secondResponse.statusCode).toBe(202);
    const secondPayload = secondResponse.json();
    expect(secondPayload.policyAction).toBe("allow");
    expect(secondPayload.sessionId).toBe(firstPayload.sessionId);
  });
});
