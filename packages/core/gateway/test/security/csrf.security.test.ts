import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAuthHeader, createTestApp } from "../helpers/test-app.js";

describe("csrf protection", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let authHeader: string;

  beforeAll(async () => {
    const setup = await createTestApp();
    app = setup.app;
    authHeader = createAuthHeader(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it("blocks state-changing requests without valid csrf token", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader
      },
      payload: {
        channel: "webchat",
        content: "Try action"
      }
    });

    expect(response.statusCode).toBe(403);
    const payload = response.json();
    expect(payload.error).toBe("csrf_forbidden");
  });
});

