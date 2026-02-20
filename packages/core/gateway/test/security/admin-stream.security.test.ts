import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp } from "../helpers/test-app.js";

describe("admin websocket stream security", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let token: string;
  let viewerToken: string;

  beforeAll(async () => {
    const setup = await createTestApp({
      wsAllowedOrigins: ["http://localhost:3000"]
    });
    app = setup.app;
    token = app.jwt.sign({
      sub: "admin-user",
      role: "admin",
      workspaceId: "default-admin-user"
    });
    viewerToken = app.jwt.sign({
      sub: "viewer-user",
      role: "viewer",
      workspaceId: "default-viewer-user"
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it("rejects unknown origin", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/admin/stream?token=${encodeURIComponent(token)}`,
      headers: {
        origin: "https://evil.example.com"
      }
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("ws_origin_forbidden");
  });

  it("rejects missing token", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/stream",
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(400);
  });

  it("returns upgrade required for valid handshake path", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/admin/stream?token=${encodeURIComponent(token)}`,
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(426);
  });

  it("rejects non-admin token", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/admin/stream?token=${encodeURIComponent(viewerToken)}`,
      headers: {
        origin: "http://localhost:3000"
      }
    });

    expect(response.statusCode).toBe(401);
  });
});
