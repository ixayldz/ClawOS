import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAuthHeader, createTestApp } from "../helpers/test-app.js";

describe("gateway rate limiter integration", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let csrfSecret: string;
  let authHeader: string;

  beforeAll(async () => {
    const setup = await createTestApp({
      rateLimitPerMinute: 1
    });
    app = setup.app;
    csrfSecret = setup.config.csrfSecret;
    authHeader = createAuthHeader(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it("applies limits per user and channel", async () => {
    const headers = {
      authorization: authHeader,
      "x-csrf-token": csrfSecret
    };

    const first = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers,
      payload: {
        channel: "webchat",
        content: "first webchat message"
      }
    });
    expect(first.statusCode).toBe(202);

    const second = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers,
      payload: {
        channel: "slack",
        content: "first slack message"
      }
    });
    expect(second.statusCode).toBe(202);

    const third = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers,
      payload: {
        channel: "webchat",
        content: "second webchat message"
      }
    });
    expect(third.statusCode).toBe(429);
    expect(third.headers["retry-after"]).toBeDefined();
    expect(third.headers["x-rate-limit-notify"]).toBe("throttled");

    const payload = third.json();
    expect(payload.error).toBe("rate_limit_exceeded");
    expect(payload.channel).toBe("webchat");
    expect(typeof payload.retryAfterSeconds).toBe("number");
  });
});
