import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAuthHeader, createTestApp } from "../helpers/test-app.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIfPostgres = testDatabaseUrl ? describe : describe.skip;

describeIfPostgres("gateway postgres runtime", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let authHeader = "";
  let csrfSecret = "";

  beforeAll(async () => {
    const setup = await createTestApp({
      dbDialect: "postgresql",
      databaseUrl: testDatabaseUrl
    });
    app = setup.app;
    csrfSecret = setup.config.csrfSecret;
    authHeader = createAuthHeader(app, "operator");
  });

  afterAll(async () => {
    await app.close();
  });

  it("persists memory and semantic memory through postgres stores", async () => {
    const messageResponse = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "remember postgres runtime integration"
      }
    });
    expect(messageResponse.statusCode).toBe(202);

    const listMemoryResponse = await app.inject({
      method: "GET",
      url: "/api/v1/memory",
      headers: {
        authorization: authHeader
      }
    });
    expect(listMemoryResponse.statusCode).toBe(200);
    expect(Array.isArray(listMemoryResponse.json().sessions)).toBe(true);
    expect(listMemoryResponse.json().sessions.length).toBeGreaterThan(0);

    const semanticCreateResponse = await app.inject({
      method: "POST",
      url: "/api/v1/memory/semantic",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "postgres semantic memory marker"
      }
    });
    expect(semanticCreateResponse.statusCode).toBe(201);

    const semanticSearchResponse = await app.inject({
      method: "GET",
      url: "/api/v1/memory/semantic/search?query=postgres%20semantic&channel=webchat",
      headers: {
        authorization: authHeader
      }
    });
    expect(semanticSearchResponse.statusCode).toBe(200);
    const payload = semanticSearchResponse.json();
    expect(Array.isArray(payload.memories)).toBe(true);
    expect(
      payload.memories.some((entry: { content: string }) => entry.content.includes("postgres"))
    ).toBe(true);
  });

  it("persists workspace records across app restarts", async () => {
    const userSub = `postgres-runtime-${Date.now().toString(16)}`;
    const userWorkspaceId = `default-${userSub}`;

    const first = await createTestApp({
      dbDialect: "postgresql",
      databaseUrl: testDatabaseUrl
    });
    const firstAuthHeader = createAuthHeader(first.app, "owner", {
      sub: userSub,
      workspaceId: userWorkspaceId
    });

    const createResponse = await first.app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: {
        authorization: firstAuthHeader,
        "x-csrf-token": first.config.csrfSecret
      },
      payload: {
        name: "Postgres Restart Persistence"
      }
    });
    expect(createResponse.statusCode).toBe(201);
    const createdWorkspaceId = createResponse.json().workspace.id as string;
    await first.app.close();

    const second = await createTestApp({
      dbDialect: "postgresql",
      databaseUrl: testDatabaseUrl
    });
    const secondAuthHeader = createAuthHeader(second.app, "owner", {
      sub: userSub,
      workspaceId: userWorkspaceId
    });

    const listResponse = await second.app.inject({
      method: "GET",
      url: "/api/v1/workspaces",
      headers: {
        authorization: secondAuthHeader
      }
    });
    expect(listResponse.statusCode).toBe(200);
    const workspaces = listResponse.json().workspaces as Array<{ id: string }>;
    expect(workspaces.some((workspace) => workspace.id === createdWorkspaceId)).toBe(true);
    await second.app.close();
  });

  it("persists general settings across app restarts", async () => {
    const userSub = `postgres-settings-${Date.now().toString(16)}`;
    const userWorkspaceId = `default-${userSub}`;

    const first = await createTestApp({
      dbDialect: "postgresql",
      databaseUrl: testDatabaseUrl
    });
    const firstAuthHeader = createAuthHeader(first.app, "owner", {
      sub: userSub,
      workspaceId: userWorkspaceId
    });

    const updateResponse = await first.app.inject({
      method: "PUT",
      url: "/api/v1/settings/general",
      headers: {
        authorization: firstAuthHeader,
        "x-csrf-token": first.config.csrfSecret
      },
      payload: {
        defaultModel: "openai/gpt-4.1-mini",
        auditRetentionDays: 45,
        maintenanceMode: true
      }
    });
    expect(updateResponse.statusCode).toBe(200);
    await first.app.close();

    const second = await createTestApp({
      dbDialect: "postgresql",
      databaseUrl: testDatabaseUrl
    });
    const secondAuthHeader = createAuthHeader(second.app, "owner", {
      sub: userSub,
      workspaceId: userWorkspaceId
    });

    const getResponse = await second.app.inject({
      method: "GET",
      url: "/api/v1/settings/general",
      headers: {
        authorization: secondAuthHeader
      }
    });
    expect(getResponse.statusCode).toBe(200);
    const settings = getResponse.json().settings as {
      defaultModel: string;
      auditRetentionDays: number;
      maintenanceMode: boolean;
    };
    expect(settings.defaultModel).toBe("openai/gpt-4.1-mini");
    expect(settings.auditRetentionDays).toBe(45);
    expect(settings.maintenanceMode).toBe(true);
    await second.app.close();
  });

  it("persists recovery status checkpoints across app restarts", async () => {
    const userSub = `postgres-recovery-${Date.now().toString(16)}`;
    const userWorkspaceId = `default-${userSub}`;
    const recoveryAuthHeaderFirst = createAuthHeader(app, "owner", {
      sub: userSub,
      workspaceId: userWorkspaceId
    });

    const messageResponse = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: recoveryAuthHeaderFirst,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "trigger checkpoint persistence"
      }
    });
    expect(messageResponse.statusCode).toBe(202);

    const statusBeforeRestart = await app.inject({
      method: "GET",
      url: "/api/v1/recovery/status",
      headers: {
        authorization: recoveryAuthHeaderFirst
      }
    });
    expect(statusBeforeRestart.statusCode).toBe(200);
    const beforePayload = statusBeforeRestart.json() as {
      lastCheckpointAtMs?: number;
    };
    expect(beforePayload.lastCheckpointAtMs).toBeGreaterThan(0);

    const restarted = await createTestApp({
      dbDialect: "postgresql",
      databaseUrl: testDatabaseUrl
    });
    const recoveryAuthHeaderSecond = createAuthHeader(restarted.app, "owner", {
      sub: userSub,
      workspaceId: userWorkspaceId
    });

    const statusAfterRestart = await restarted.app.inject({
      method: "GET",
      url: "/api/v1/recovery/status",
      headers: {
        authorization: recoveryAuthHeaderSecond
      }
    });
    expect(statusAfterRestart.statusCode).toBe(200);
    const afterPayload = statusAfterRestart.json() as {
      lastCheckpointAtMs?: number;
    };
    expect(afterPayload.lastCheckpointAtMs).toBeGreaterThanOrEqual(
      beforePayload.lastCheckpointAtMs ?? 0
    );
    await restarted.app.close();
  });
});
