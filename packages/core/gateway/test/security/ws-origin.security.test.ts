import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAuthHeader, createTestApp } from "../helpers/test-app.js";

describe("websocket origin protection", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let streamToken: string;

  beforeAll(async () => {
    const setup = await createTestApp({
      wsAllowedOrigins: ["http://localhost:3000"]
    });
    app = setup.app;
    streamToken = createAuthHeader(app).replace("Bearer ", "");
  });

  afterAll(async () => {
    await app.close();
  });

  it("rejects unknown origin", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/messages/stream?traceId=trace-1&token=${streamToken}`,
      headers: {
        origin: "https://evil.example.com"
      }
    });

    expect(response.statusCode).toBe(403);
    const payload = response.json();
    expect(payload.error).toBe("ws_origin_forbidden");
  });

  it("accepts known origin for handshake path", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/messages/stream?traceId=trace-1&token=${streamToken}`,
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(426);
    const payload = response.json();
    expect(payload.error).toBe("upgrade_required");
  });

  it("rejects missing stream token", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/messages/stream?traceId=trace-1",
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(400);
    const payload = response.json();
    expect(payload.error).toBe("invalid_request");
  });

  it("rejects unknown origin for sse stream", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/messages/stream/sse?traceId=trace-1&token=${streamToken}`,
      headers: {
        origin: "https://evil.example.com"
      }
    });

    expect(response.statusCode).toBe(403);
    const payload = response.json();
    expect(payload.error).toBe("ws_origin_forbidden");
  });

  it("rejects missing token for sse stream", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/messages/stream/sse?traceId=trace-1",
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(400);
    const payload = response.json();
    expect(payload.error).toBe("invalid_request");
  });

  it("rejects unknown origin for talk mode stream", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/talk-mode/stream?token=${streamToken}`,
      headers: {
        origin: "https://evil.example.com"
      }
    });

    expect(response.statusCode).toBe(403);
    const payload = response.json();
    expect(payload.error).toBe("ws_origin_forbidden");
  });

  it("accepts known origin for talk mode stream handshake path", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/talk-mode/stream?token=${streamToken}`,
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(426);
    const payload = response.json();
    expect(payload.error).toBe("upgrade_required");
  });

  it("rejects missing token for talk mode stream", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/talk-mode/stream",
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(400);
    const payload = response.json();
    expect(payload.error).toBe("invalid_request");
  });
});
