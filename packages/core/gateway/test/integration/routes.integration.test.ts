import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generateTotpCode } from "../../src/identity/mfa/totp.js";
import { createAuthHeader, createTestApp } from "../helpers/test-app.js";

describe("gateway integration routes", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let csrfSecret: string;
  let authHeader: string;
  let adminAuthHeader: string;
  let ownerAuthHeader: string;
  let workspaceAAdminAuthHeader: string;
  let workspaceBAdminAuthHeader: string;
  let trackedSessionId = "";
  let kycSecret = "";
  let blueBubblesSecret = "";
  let whatsappSecret = "";
  let slackSecret = "";
  let telegramSecret = "";
  let agentSecret = "";
  let metricsToken = "";

  beforeAll(async () => {
    const setup = await createTestApp();
    app = setup.app;
    csrfSecret = setup.config.csrfSecret;
    authHeader = createAuthHeader(app);
    adminAuthHeader = createAuthHeader(app, "admin");
    ownerAuthHeader = createAuthHeader(app, "owner");
    workspaceAAdminAuthHeader = createAuthHeader(app, "admin", {
      workspaceId: "workspace-a"
    });
    workspaceBAdminAuthHeader = createAuthHeader(app, "admin", {
      workspaceId: "workspace-b"
    });
    kycSecret = setup.config.kycWebhookSecret;
    blueBubblesSecret = setup.config.blueBubblesWebhookSecret;
    whatsappSecret = setup.config.whatsappWebhookSecret;
    slackSecret = setup.config.slackWebhookSecret;
    telegramSecret = setup.config.telegramWebhookSecret;
    agentSecret = setup.config.agentWebhookSecret;
    metricsToken = setup.config.metricsInternalToken ?? "";
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves health without auth", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/health"
    });

    expect(response.statusCode).toBe(200);
  });

  it("serves internal metrics with token", async () => {
    const unauthorizedResponse = await app.inject({
      method: "GET",
      url: "/api/v1/metrics"
    });
    expect(unauthorizedResponse.statusCode).toBe(401);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/metrics",
      headers: {
        "x-internal-token": metricsToken
      }
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");
    expect(response.body).toContain("clawos_process_uptime_seconds");
  });

  it("rejects message request without auth", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      payload: {
        channel: "webchat",
        content: "hello"
      }
    });

    expect(response.statusCode).toBe(401);
  });

  it("rejects invalid payload after auth and csrf checks", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "telegram",
        content: ""
      }
    });

    expect(response.statusCode).toBe(400);
  });

  it("accepts valid message request", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Organize invoices"
      }
    });

    expect(response.statusCode).toBe(202);
    const payload = response.json();
    expect(payload.status).toBe("processing");
    expect(payload.policyAction).toBe("allow");
    expect(payload.traceId).toBeTypeOf("string");
    expect(payload.sessionId).toBeTypeOf("string");
    expect(payload.streamUrl).toContain("traceId=");
    trackedSessionId = payload.sessionId;
  });

  it("replays execution events over websocket stream", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Summarize this note"
      }
    });

    expect(response.statusCode).toBe(202);
    const payload = response.json();
    expect(payload.status).toBe("processing");
    expect(typeof payload.streamUrl).toBe("string");

    const streamUrl = new URL(payload.streamUrl as string);
    const ws = await app.injectWS(`${streamUrl.pathname}${streamUrl.search}`, {
      headers: {
        origin: "http://localhost:3000"
      }
    });

    const received: Array<Record<string, unknown>> = [];
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Timed out waiting for websocket execution events"));
      }, 2000);

      ws.on("message", (data: Buffer) => {
        try {
          const message = JSON.parse(data.toString("utf8")) as Record<string, unknown>;
          received.push(message);

          const eventName = message.event;
          const streamData =
            typeof message.data === "object" && message.data !== null
              ? (message.data as Record<string, unknown>)
              : null;
          if (eventName === "execution" && streamData?.type === "status") {
            clearTimeout(timeout);
            resolve();
          }
        } catch (error) {
          clearTimeout(timeout);
          reject(error);
        }
      });

      ws.on("error", (error: Error) => {
        clearTimeout(timeout);
        reject(error);
      });

      ws.send(
        JSON.stringify({
          action: "replay"
        })
      );
    });

    ws.terminate();

    const hasAgentEvent = received.some((message) => {
      const eventName = message.event;
      const streamData =
        typeof message.data === "object" && message.data !== null
          ? (message.data as Record<string, unknown>)
          : null;
      return eventName === "execution" && streamData?.type === "agent_event";
    });
    expect(hasAgentEvent).toBe(true);

    const hasStageEvent = received.some((message) => {
      const eventName = message.event;
      const streamData =
        typeof message.data === "object" && message.data !== null
          ? (message.data as Record<string, unknown>)
          : null;
      return eventName === "execution" && streamData?.type === "stage";
    });
    expect(hasStageEvent).toBe(true);

    const hasProcessingStatus = received.some((message) => {
      const eventName = message.event;
      const streamData =
        typeof message.data === "object" && message.data !== null
          ? (message.data as Record<string, unknown>)
          : null;
      const payloadData =
        typeof streamData?.payload === "object" && streamData.payload !== null
          ? (streamData.payload as Record<string, unknown>)
          : null;
      return eventName === "execution" && streamData?.type === "status" && payloadData?.status === "processing";
    });
    expect(hasProcessingStatus).toBe(true);
  });

  it("denies viewer role by policy", async () => {
    const viewerAuthHeader = createAuthHeader(app, "viewer");
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: viewerAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Please fetch docs"
      }
    });

    expect(response.statusCode).toBe(403);
    const payload = response.json();
    expect(payload.error).toBe("policy_denied");
  });

  it("creates pending approval for destructive requests", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "delete stale invoice file"
      }
    });

    expect(response.statusCode).toBe(202);
    const payload = response.json();
    expect(payload.status).toBe("pending_approval");
    expect(payload.policyAction).toBe("require_approval");
    expect(payload.approvalId).toBeTypeOf("string");

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/approvals?status=pending",
      headers: {
        authorization: authHeader
      }
    });

    expect(listResponse.statusCode).toBe(200);
    const listPayload = listResponse.json();
    expect(Array.isArray(listPayload.approvals)).toBe(true);
    expect(listPayload.approvals.length).toBeGreaterThan(0);
    expect(listPayload.approvals[0].plan).toBeDefined();

    const isolatedListResponse = await app.inject({
      method: "GET",
      url: "/api/v1/approvals?status=pending",
      headers: {
        authorization: workspaceAAdminAuthHeader
      }
    });
    expect(isolatedListResponse.statusCode).toBe(200);
    const isolatedPayload = isolatedListResponse.json();
    expect(
      isolatedPayload.approvals.some((approval: { id: string }) => approval.id === payload.approvalId)
    ).toBe(false);

    const decideResponse = await app.inject({
      method: "POST",
      url: `/api/v1/approvals/${payload.approvalId}`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        decision: "approved"
      }
    });

    expect(decideResponse.statusCode).toBe(200);
    const decidePayload = decideResponse.json();
    expect(decidePayload.status).toBe("approved");
    expect(decidePayload.decidedBy).toBeTypeOf("string");
  });

  it("executes agent endpoint and returns execution events", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/agent/execute",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Summarize this note"
      }
    });

    expect(response.statusCode).toBe(202);
    const payload = response.json();
    expect(payload.status).toBe("processing");
    expect(Array.isArray(payload.events)).toBe(true);
    expect(payload.events.length).toBeGreaterThan(0);
  });

  it("lists and exports audit logs", async () => {
    await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Record this audit event"
      }
    });

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/audit?limit=10",
      headers: {
        authorization: authHeader
      }
    });

    expect(listResponse.statusCode).toBe(200);
    const listPayload = listResponse.json();
    expect(Array.isArray(listPayload.records)).toBe(true);
    expect(listPayload.records.length).toBeGreaterThan(0);

    const exportResponse = await app.inject({
      method: "GET",
      url: "/api/v1/audit/export?limit=10",
      headers: {
        authorization: authHeader
      }
    });

    expect(exportResponse.statusCode).toBe(200);
    expect(exportResponse.headers["content-type"]).toContain("application/x-ndjson");
    expect(exportResponse.body.length).toBeGreaterThan(0);
  });

  it("returns recovery status and handles missing replay record", async () => {
    const statusResponse = await app.inject({
      method: "GET",
      url: "/api/v1/recovery/status",
      headers: {
        authorization: authHeader
      }
    });

    expect(statusResponse.statusCode).toBe(200);
    const statusPayload = statusResponse.json();
    expect(typeof statusPayload.healthy).toBe("boolean");
    expect(typeof statusPayload.workerPool?.workers).toBe("number");
    expect(typeof statusPayload.workerPool?.queuedJobs).toBe("number");

    const replayResponse = await app.inject({
      method: "POST",
      url: "/api/v1/recovery/replay/unknown-id",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      }
    });

    expect(replayResponse.statusCode).toBe(404);
  });

  it("supports agent CRUD routes for admin role", async () => {
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/agents",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "Finance Agent",
        model: "openai/gpt-4o-mini",
        status: "active"
      }
    });

    expect(createResponse.statusCode).toBe(201);
    const created = createResponse.json();
    expect(created.agent.id).toBeTypeOf("string");

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/agents?limit=10",
      headers: {
        authorization: authHeader
      }
    });

    expect(listResponse.statusCode).toBe(200);
    const listPayload = listResponse.json();
    expect(Array.isArray(listPayload.agents)).toBe(true);
    expect(listPayload.agents.some((agent: { id: string }) => agent.id === created.agent.id)).toBe(
      true
    );

    const updateResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/agents/${created.agent.id}`,
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        model: "openai/gpt-4.1-mini",
        status: "paused"
      }
    });

    expect(updateResponse.statusCode).toBe(200);
    const updated = updateResponse.json();
    expect(updated.agent.model).toBe("openai/gpt-4.1-mini");
    expect(updated.agent.status).toBe("paused");

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/agents/${created.agent.id}`,
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      }
    });

    expect(deleteResponse.statusCode).toBe(204);
  });

  it("manages vault secrets for owner role", async () => {
    const forbiddenCreate = await app.inject({
      method: "POST",
      url: "/api/v1/vault/secrets",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        value: "top-secret"
      }
    });
    expect(forbiddenCreate.statusCode).toBe(403);

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/vault/secrets",
      headers: {
        authorization: ownerAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        value: "top-secret",
        metadata: {
          purpose: "integration-test"
        }
      }
    });
    expect(createResponse.statusCode).toBe(201);
    const created = createResponse.json();
    expect(typeof created.ref).toBe("string");

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/vault/secrets",
      headers: {
        authorization: ownerAuthHeader
      }
    });
    expect(listResponse.statusCode).toBe(200);
    expect(listResponse.json().refs).toContain(created.ref);

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: "/api/v1/vault/secrets",
      headers: {
        authorization: ownerAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        ref: created.ref
      }
    });
    expect(deleteResponse.statusCode).toBe(200);
    expect(deleteResponse.json().removed).toBe(true);
  });

  it("manages skills through /api/v1/skills routes", async () => {
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/skills",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        slug: "skill-api-managed",
        name: "Skill API Managed",
        description: "Managed from generic skill API",
        category: "ops"
      }
    });
    expect(createResponse.statusCode).toBe(201);
    const createdSkill = createResponse.json().skill;
    expect(typeof createdSkill.id).toBe("string");

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/skills?limit=20",
      headers: {
        authorization: adminAuthHeader
      }
    });
    expect(listResponse.statusCode).toBe(200);
    expect(
      listResponse.json().skills.some((entry: { id: string }) => entry.id === createdSkill.id)
    ).toBe(true);

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/skills/${createdSkill.id}`,
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      }
    });
    expect(deleteResponse.statusCode).toBe(200);
    expect(deleteResponse.json().removed).toBe(true);
  });

  it("isolates agents by workspace id", async () => {
    const createA = await app.inject({
      method: "POST",
      url: "/api/v1/agents",
      headers: {
        authorization: workspaceAAdminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "Workspace A Agent",
        model: "openai/gpt-4o-mini"
      }
    });
    expect(createA.statusCode).toBe(201);
    const agentA = createA.json().agent;

    const createB = await app.inject({
      method: "POST",
      url: "/api/v1/agents",
      headers: {
        authorization: workspaceBAdminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "Workspace B Agent",
        model: "openai/gpt-4o-mini"
      }
    });
    expect(createB.statusCode).toBe(201);
    const agentB = createB.json().agent;

    const listA = await app.inject({
      method: "GET",
      url: "/api/v1/agents?limit=50",
      headers: {
        authorization: workspaceAAdminAuthHeader
      }
    });
    expect(listA.statusCode).toBe(200);
    const payloadA = listA.json();
    const idsA = payloadA.agents.map((agent: { id: string }) => agent.id);
    expect(idsA).toContain(agentA.id);
    expect(idsA).not.toContain(agentB.id);

    const listB = await app.inject({
      method: "GET",
      url: "/api/v1/agents?limit=50",
      headers: {
        authorization: workspaceBAdminAuthHeader
      }
    });
    expect(listB.statusCode).toBe(200);
    const payloadB = listB.json();
    const idsB = payloadB.agents.map((agent: { id: string }) => agent.id);
    expect(idsB).toContain(agentB.id);
    expect(idsB).not.toContain(agentA.id);
  });

  it("supports workspace lifecycle endpoints", async () => {
    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/workspaces",
      headers: {
        authorization: authHeader
      }
    });
    expect(listResponse.statusCode).toBe(200);
    const listed = listResponse.json();
    expect(Array.isArray(listed.workspaces)).toBe(true);
    expect(listed.workspaces.length).toBeGreaterThan(0);

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "Workspace Integration Test"
      }
    });
    expect(createResponse.statusCode).toBe(201);
    const created = createResponse.json();
    expect(created.workspace.name).toBe("Workspace Integration Test");

    const membersResponse = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${created.workspace.id}/members`,
      headers: {
        authorization: authHeader
      }
    });
    expect(membersResponse.statusCode).toBe(200);
    const membersPayload = membersResponse.json();
    expect(Array.isArray(membersPayload.members)).toBe(true);
    const ownerMember = membersPayload.members.find(
      (member: { userId: string; role: string }) => member.userId === "user-test"
    );
    expect(ownerMember?.role).toBe("owner");

    const inviteResponse = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${created.workspace.id}/invites`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        email: "guest@example.com",
        role: "operator"
      }
    });
    expect(inviteResponse.statusCode).toBe(201);
    const invitePayload = inviteResponse.json();
    expect(invitePayload.invite.id).toBeTypeOf("string");

    const guestAuth = createAuthHeader(app, "operator", { sub: "guest-user" });
    const acceptResponse = await app.inject({
      method: "POST",
      url: `/api/v1/invites/${invitePayload.invite.id}/accept`,
      headers: {
        authorization: guestAuth,
        "x-csrf-token": csrfSecret
      },
      payload: {
        email: "guest@example.com"
      }
    });
    expect(acceptResponse.statusCode).toBe(200);

    const membersAfterInvite = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${created.workspace.id}/members`,
      headers: {
        authorization: authHeader
      }
    });
    expect(membersAfterInvite.statusCode).toBe(200);
    const membersAfterPayload = membersAfterInvite.json();
    const guestMember = membersAfterPayload.members.find(
      (member: { userId: string }) => member.userId === "guest-user"
    );
    expect(guestMember).toBeDefined();

    const promoteResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/workspaces/${created.workspace.id}/members/guest-user`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        role: "admin"
      }
    });
    expect(promoteResponse.statusCode).toBe(200);
    expect(promoteResponse.json().membership.role).toBe("admin");

    const demoteSelfFromOwner = await app.inject({
      method: "PATCH",
      url: `/api/v1/workspaces/${created.workspace.id}/members/user-test`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        role: "viewer"
      }
    });
    expect(demoteSelfFromOwner.statusCode).toBe(403);

    const removeMemberResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/workspaces/${created.workspace.id}/members/guest-user`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      }
    });
    expect(removeMemberResponse.statusCode).toBe(200);
    expect(removeMemberResponse.json().removed).toBe(true);

    const configInitialResponse = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${created.workspace.id}/agent-config`,
      headers: {
        authorization: authHeader
      }
    });
    expect(configInitialResponse.statusCode).toBe(200);
    const initialEtag = configInitialResponse.headers.etag;
    expect(typeof initialEtag).toBe("string");

    const configUpdateResponse = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${created.workspace.id}/agent-config`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret,
        "if-match": initialEtag as string
      },
      payload: {
        config: {
          defaultModel: "openai/gpt-4o-mini"
        }
      }
    });
    expect(configUpdateResponse.statusCode).toBe(200);
    const updatedEtag = configUpdateResponse.headers.etag;
    expect(typeof updatedEtag).toBe("string");
    expect(updatedEtag).not.toBe(initialEtag);

    const staleUpdateResponse = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${created.workspace.id}/agent-config`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret,
        "if-match": initialEtag as string
      },
      payload: {
        config: {
          defaultModel: "anthropic/claude-sonnet-4-6"
        }
      }
    });
    expect(staleUpdateResponse.statusCode).toBe(412);
  });

  it("updates channel settings with admin role", async () => {
    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/settings/channels",
      headers: {
        authorization: authHeader
      }
    });

    expect(listResponse.statusCode).toBe(200);
    const payload = listResponse.json();
    expect(Array.isArray(payload.channels)).toBe(true);

    const updateResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/channels/slack",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enabled: false
      }
    });

    expect(updateResponse.statusCode).toBe(200);
    const updated = updateResponse.json();
    expect(updated.channel).toBe("slack");
    expect(updated.enabled).toBe(false);
  });

  it("updates general settings with admin role", async () => {
    const getResponse = await app.inject({
      method: "GET",
      url: "/api/v1/settings/general",
      headers: {
        authorization: authHeader
      }
    });

    expect(getResponse.statusCode).toBe(200);
    const current = getResponse.json();
    expect(current.settings.defaultModel).toBeTypeOf("string");

    const updateResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/general",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        defaultModel: "anthropic/claude-sonnet-4-6",
        auditRetentionDays: 90,
        maintenanceMode: true
      }
    });

    expect(updateResponse.statusCode).toBe(200);
    const updated = updateResponse.json();
    expect(updated.settings.defaultModel).toBe("anthropic/claude-sonnet-4-6");
    expect(updated.settings.auditRetentionDays).toBe(90);
    expect(updated.settings.maintenanceMode).toBe(true);
  });

  it("manages policy rules and enforces dynamic rule evaluation", async () => {
    const createRuleResponse = await app.inject({
      method: "POST",
      url: "/api/v1/policy/rules",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "deny-note-echo",
        action: "deny",
        reason: "Echo tool is blocked by policy editor",
        match: {
          toolNameContains: "notes.echo"
        }
      }
    });
    expect(createRuleResponse.statusCode).toBe(201);
    const createdRule = createRuleResponse.json().rule;
    expect(createdRule.id).toBeTypeOf("string");

    const blockedResponse = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "just echo this line"
      }
    });
    expect(blockedResponse.statusCode).toBe(403);
    expect(blockedResponse.json().error).toBe("policy_denied");

    const deleteRuleResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/policy/rules/${createdRule.id}`,
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      }
    });
    expect(deleteRuleResponse.statusCode).toBe(200);
    expect(deleteRuleResponse.json().removed).toBe(true);
  });

  it("manages dlp rules and blocks sensitive output", async () => {
    const createRuleResponse = await app.inject({
      method: "POST",
      url: "/api/v1/security/dlp/rules",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "deny-ssn",
        action: "deny",
        pattern: "\\b\\d{3}-\\d{2}-\\d{4}\\b"
      }
    });
    expect(createRuleResponse.statusCode).toBe(201);
    const createdRule = createRuleResponse.json().rule;
    expect(createdRule.id).toBeTypeOf("string");

    const blockedResponse = await app.inject({
      method: "POST",
      url: "/api/v1/messages",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "echo customer ssn 123-45-6789"
      }
    });
    expect(blockedResponse.statusCode).toBe(403);
    expect(blockedResponse.json().error).toBe("policy_denied");

    const deleteRuleResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/security/dlp/rules/${createdRule.id}`,
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      }
    });
    expect(deleteRuleResponse.statusCode).toBe(200);
    expect(deleteRuleResponse.json().removed).toBe(true);
  });

  it("manages observability routes for admin role", async () => {
    const siemGetResponse = await app.inject({
      method: "GET",
      url: "/api/v1/observability/siem",
      headers: {
        authorization: adminAuthHeader
      }
    });
    expect(siemGetResponse.statusCode).toBe(200);
    expect(typeof siemGetResponse.json().config.enabled).toBe("boolean");

    const siemUpdateResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/observability/siem",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enabled: true,
        provider: "datadog",
        endpoint: "https://siem.example.com/events",
        index: "clawos-audit"
      }
    });
    expect(siemUpdateResponse.statusCode).toBe(200);
    expect(siemUpdateResponse.json().config.enabled).toBe(true);
    expect(siemUpdateResponse.json().config.provider).toBe("datadog");

    const otelUpdateResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/observability/otel",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enabled: true,
        endpoint: "https://otel.example.com/v1/traces",
        serviceName: "clawos-gateway-test",
        sampleRate: 0.5
      }
    });
    expect(otelUpdateResponse.statusCode).toBe(200);
    expect(otelUpdateResponse.json().config.enabled).toBe(true);
    expect(otelUpdateResponse.json().config.sampleRate).toBe(0.5);

    const otelGetResponse = await app.inject({
      method: "GET",
      url: "/api/v1/observability/otel",
      headers: {
        authorization: adminAuthHeader
      }
    });
    expect(otelGetResponse.statusCode).toBe(200);
    const otelPayload = otelGetResponse.json();
    expect(typeof otelPayload.activeTraces).toBe("number");
    expect(typeof otelPayload.metrics.totalExecutions).toBe("number");
  });

  it("manages workspace audit retention policy", async () => {
    const getPolicyResponse = await app.inject({
      method: "GET",
      url: "/api/v1/audit/retention",
      headers: {
        authorization: authHeader
      }
    });
    expect(getPolicyResponse.statusCode).toBe(200);
    const initialPolicy = getPolicyResponse.json().policy;
    expect(initialPolicy.workspaceId).toBe("default-user-test");

    const updateLimitedResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/audit/retention",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        mode: "limited",
        retentionDays: 120
      }
    });
    expect(updateLimitedResponse.statusCode).toBe(200);
    expect(updateLimitedResponse.json().policy.mode).toBe("limited");
    expect(updateLimitedResponse.json().policy.retentionDays).toBe(120);

    const updateUnlimitedResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/audit/retention",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        mode: "unlimited"
      }
    });
    expect(updateUnlimitedResponse.statusCode).toBe(200);
    expect(updateUnlimitedResponse.json().policy.mode).toBe("unlimited");
    expect(updateUnlimitedResponse.json().policy.retentionDays).toBeUndefined();
  });

  it("returns cost summary and channel health", async () => {
    const costResponse = await app.inject({
      method: "GET",
      url: "/api/v1/cost/summary",
      headers: {
        authorization: authHeader
      }
    });
    expect(costResponse.statusCode).toBe(200);
    const costPayload = costResponse.json();
    expect(costPayload.currency).toBe("USD");
    expect(typeof costPayload.totalCostUsd).toBe("number");
    expect(typeof costPayload.budgetAction).toBe("string");

    const channelHealthResponse = await app.inject({
      method: "GET",
      url: "/api/v1/channels/health",
      headers: {
        authorization: authHeader
      }
    });
    expect(channelHealthResponse.statusCode).toBe(200);
    const channelHealthPayload = channelHealthResponse.json();
    expect(Array.isArray(channelHealthPayload.channels)).toBe(true);
    expect(
      channelHealthPayload.channels.some((entry: { channel: string }) => entry.channel === "webchat")
    ).toBe(true);
  });

  it("validates workflow dsl yaml", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/workflows/validate",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        format: "yaml",
        source:
          "name: invoice-workflow\nversion: v1\nsteps:\n  - id: fetch\n    tool: http.get\n  - id: summarize\n    tool: notes.echo"
      }
    });

    expect(response.statusCode).toBe(200);
    const payload = response.json();
    expect(payload.valid).toBe(true);
    expect(payload.workflow.name).toBe("invoice-workflow");
    expect(payload.workflow.steps.length).toBe(2);
  });

  it("lists and deletes memory records for the current user", async () => {
    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/memory?channel=webchat",
      headers: {
        authorization: authHeader
      }
    });

    expect(listResponse.statusCode).toBe(200);
    const listPayload = listResponse.json();
    expect(Array.isArray(listPayload.sessions)).toBe(true);
    expect(listPayload.sessions.length).toBeGreaterThan(0);

    const session = listPayload.sessions.find(
      (entry: { sessionId: string }) => entry.sessionId === trackedSessionId
    );
    expect(session).toBeDefined();
    expect(session.workspaceId).toBe("default-user-test");

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/memory?channel=webchat&sessionId=${encodeURIComponent(trackedSessionId)}`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      }
    });

    expect(deleteResponse.statusCode).toBe(200);
    const deletePayload = deleteResponse.json();
    expect(typeof deletePayload.deletedSessions).toBe("number");
    expect(deletePayload.deletedSessions).toBeGreaterThanOrEqual(1);
  });

  it("stores and searches semantic memory with rag context", async () => {
    const rememberResponse = await app.inject({
      method: "POST",
      url: "/api/v1/memory/semantic",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Enterprise invoice policy allows net-30 and escalation to finance owner",
        metadata: {
          source: "integration-test"
        }
      }
    });

    expect(rememberResponse.statusCode).toBe(201);
    const remembered = rememberResponse.json();
    expect(remembered.memory.id).toBeTypeOf("string");

    const searchResponse = await app.inject({
      method: "GET",
      url: "/api/v1/memory/semantic/search?query=invoice%20policy&topK=5",
      headers: {
        authorization: authHeader
      }
    });

    expect(searchResponse.statusCode).toBe(200);
    const payload = searchResponse.json();
    expect(payload.query).toBe("invoice policy");
    expect(Array.isArray(payload.memories)).toBe(true);
    expect(payload.memories.length).toBeGreaterThan(0);
    expect(typeof payload.ragContext).toBe("string");
  });

  it("handles edge node lifecycle and ota flows", async () => {
    const registerResponse = await app.inject({
      method: "POST",
      url: "/api/v1/edge/nodes/register",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "Edge Alpha",
        platform: "linux",
        arch: "x64",
        version: "1.0.0",
        capabilities: ["camera", "speaker"]
      }
    });
    expect(registerResponse.statusCode).toBe(201);
    const node = registerResponse.json().node;
    expect(node.id).toBeTypeOf("string");
    expect(node.status).toBe("online");

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/edge/nodes",
      headers: {
        authorization: authHeader
      }
    });
    expect(listResponse.statusCode).toBe(200);
    const listed = listResponse.json().nodes;
    expect(listed.some((entry: { id: string }) => entry.id === node.id)).toBe(true);

    const heartbeatResponse = await app.inject({
      method: "POST",
      url: `/api/v1/edge/nodes/${node.id}/heartbeat`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        version: "1.0.1",
        metrics: {
          cpuLoad: 0.42
        }
      }
    });
    expect(heartbeatResponse.statusCode).toBe(200);
    expect(heartbeatResponse.json().node.version).toBe("1.0.1");

    const drainResponse = await app.inject({
      method: "POST",
      url: `/api/v1/edge/nodes/${node.id}/drain`,
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        reason: "maintenance"
      }
    });
    expect(drainResponse.statusCode).toBe(200);
    expect(drainResponse.json().node.status).toBe("draining");

    const releaseResponse = await app.inject({
      method: "POST",
      url: "/api/v1/edge/ota/releases",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "stable",
        version: "1.0.2",
        artifactUrl: "https://cdn.example.com/edge-1.0.2.tgz",
        manifestSignature: "sig-v1",
        checksum: "sha256:abc123"
      }
    });
    expect(releaseResponse.statusCode).toBe(201);
    const release = releaseResponse.json().release;
    expect(release.id).toBeTypeOf("string");

    const manifestResponse = await app.inject({
      method: "GET",
      url: "/api/v1/edge/ota/manifest/stable",
      headers: {
        authorization: authHeader
      }
    });
    expect(manifestResponse.statusCode).toBe(200);
    expect(manifestResponse.json().release.id).toBe(release.id);

    const reportResponse = await app.inject({
      method: "POST",
      url: `/api/v1/edge/nodes/${node.id}/ota/report`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        releaseId: release.id,
        status: "applied",
        message: "ok"
      }
    });
    expect(reportResponse.statusCode).toBe(201);
    expect(reportResponse.json().report.releaseId).toBe(release.id);

    const reportsResponse = await app.inject({
      method: "GET",
      url: `/api/v1/edge/ota/reports?nodeId=${encodeURIComponent(node.id)}`,
      headers: {
        authorization: authHeader
      }
    });
    expect(reportsResponse.statusCode).toBe(200);
    expect(reportsResponse.json().reports.length).toBeGreaterThan(0);
  });

  it("ingests graph memory and handles voice endpoints", async () => {
    const ingestResponse = await app.inject({
      method: "POST",
      url: "/api/v1/memory/graph/ingest",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        channel: "webchat",
        content: "Invoice policy references finance owner and escalation playbook."
      }
    });
    expect(ingestResponse.statusCode).toBe(201);
    const ingestPayload = ingestResponse.json();
    expect(Array.isArray(ingestPayload.entities)).toBe(true);
    expect(ingestPayload.entities.length).toBeGreaterThan(0);

    const searchResponse = await app.inject({
      method: "GET",
      url: "/api/v1/memory/graph/search?query=invoice%20policy&limit=5",
      headers: {
        authorization: authHeader
      }
    });
    expect(searchResponse.statusCode).toBe(200);
    const searchPayload = searchResponse.json();
    expect(Array.isArray(searchPayload.entities)).toBe(true);
    expect(searchPayload.entities.length).toBeGreaterThan(0);

    const entityId = searchPayload.entities[0]?.id as string | undefined;
    if (!entityId) {
      throw new Error("Expected graph entity id in search response");
    }

    const subgraphResponse = await app.inject({
      method: "GET",
      url: `/api/v1/memory/graph/subgraph/${encodeURIComponent(entityId)}`,
      headers: {
        authorization: authHeader
      }
    });
    expect(subgraphResponse.statusCode).toBe(200);
    expect(subgraphResponse.json().entity.id).toBe(entityId);

    const sttResponse = await app.inject({
      method: "POST",
      url: "/api/v1/voice/stt",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        text: "hello from voice pipeline"
      }
    });
    expect(sttResponse.statusCode).toBe(200);
    expect(sttResponse.json().transcript).toBe("hello from voice pipeline");
    expect(sttResponse.json().model).toBe("whisper");

    const ttsResponse = await app.inject({
      method: "POST",
      url: "/api/v1/voice/tts",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        text: "hello back",
        format: "wav"
      }
    });
    expect(ttsResponse.statusCode).toBe(200);
    expect(ttsResponse.json().audioBase64).toBeTypeOf("string");
    expect(ttsResponse.json().mimeType).toBe("audio/wav");
    expect(ttsResponse.json().model).toBe("piper");

    const visionResponse = await app.inject({
      method: "POST",
      url: "/api/v1/talk-mode/vision/analyze",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        imageBase64: Buffer.from("fake-image-binary", "utf8").toString("base64"),
        prompt: "invoice screenshot"
      }
    });
    expect(visionResponse.statusCode).toBe(200);
    expect(visionResponse.json().model).toBe("vision-lite");
    expect(Array.isArray(visionResponse.json().tags)).toBe(true);
    expect(visionResponse.json().tags).toContain("invoice");
  });

  it("manages saml identity routes", async () => {
    const getResponse = await app.inject({
      method: "GET",
      url: "/api/v1/identity/saml",
      headers: {
        authorization: adminAuthHeader
      }
    });
    expect(getResponse.statusCode).toBe(200);
    const current = getResponse.json();
    expect(typeof current.config.spEntityId).toBe("string");

    const updateResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/identity/saml",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enabled: true,
        idpSsoUrl: "https://idp.example.com/sso",
        defaultRole: "admin"
      }
    });
    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.json().config.enabled).toBe(true);

    const metadataResponse = await app.inject({
      method: "GET",
      url: "/api/v1/identity/saml/metadata?workspaceId=default-user-test"
    });
    expect(metadataResponse.statusCode).toBe(200);
    expect(metadataResponse.headers["content-type"]).toContain("application/xml");

    const loginInitResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/saml/login/init",
      payload: {
        workspaceId: "default-user-test",
        relayState: "/settings/identity"
      }
    });
    expect(loginInitResponse.statusCode).toBe(200);
    expect(loginInitResponse.json().redirectUrl).toContain("SAMLRequest=");

    const assertion = Buffer.from(
      JSON.stringify({
        workspaceId: "workspace-saml",
        role: "admin",
        attributes: {
          email: "sso@example.com",
          displayName: "SSO User",
          externalId: "external-1",
          groups: ["admins"]
        }
      }),
      "utf8"
    ).toString("base64");

    const acsResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/saml/acs?workspaceId=default-user-test",
      payload: {
        assertion
      }
    });
    expect(acsResponse.statusCode).toBe(200);
    const acsPayload = acsResponse.json();
    expect(typeof acsPayload.token).toBe("string");
    expect(acsPayload.workspaceId).toBe("workspace-saml");
    expect(acsPayload.role).toBe("admin");
  });

  it("manages scim and ldap identity routes", async () => {
    const scimTokenResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/scim/tokens",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "integration-token",
        ttlDays: 30
      }
    });
    expect(scimTokenResponse.statusCode).toBe(201);
    const tokenPayload = scimTokenResponse.json();
    expect(typeof tokenPayload.token).toBe("string");

    const scimBearer = `Bearer ${tokenPayload.token}`;
    const upsertUserResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/identity/scim/users/scim-user-1",
      headers: {
        authorization: scimBearer
      },
      payload: {
        userName: "scim-user-1",
        displayName: "SCIM User",
        emails: ["scim@example.com"],
        groups: ["finance"]
      }
    });
    expect(upsertUserResponse.statusCode).toBe(200);
    expect(upsertUserResponse.json().user.id).toBe("scim-user-1");

    const listUsersResponse = await app.inject({
      method: "GET",
      url: "/api/v1/identity/scim/users",
      headers: {
        authorization: scimBearer
      }
    });
    expect(listUsersResponse.statusCode).toBe(200);
    expect(listUsersResponse.json().users.length).toBeGreaterThan(0);

    const updateLdapResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/identity/ldap",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enabled: true,
        host: "ldap.example.com",
        port: 636,
        useTls: true,
        bindDn: "cn=svc,dc=example,dc=com",
        bindSecret: "secret",
        baseDn: "dc=example,dc=com"
      }
    });
    expect(updateLdapResponse.statusCode).toBe(200);
    expect(updateLdapResponse.json().config.host).toBe("ldap.example.com");

    const syncResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/ldap/sync",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        dryRun: false,
        users: [
          {
            userName: "ldap-alice",
            displayName: "LDAP Alice",
            email: "ldap-alice@example.com",
            groups: ["it-admins"]
          }
        ]
      }
    });
    expect(syncResponse.statusCode).toBe(200);
    expect(syncResponse.json().syncedUsers).toBe(1);
  });

  it("enforces mfa step-up policy for critical admin actions", async () => {
    const enrollResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/mfa/enroll",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        issuer: "ClawOS Test",
        accountName: "admin-user"
      }
    });
    expect(enrollResponse.statusCode).toBe(201);
    const enrollmentPayload = enrollResponse.json();
    const otpauthUri = new URL(enrollmentPayload.otpauthUri as string);
    const secret = otpauthUri.searchParams.get("secret");
    expect(typeof secret).toBe("string");
    if (!secret) {
      throw new Error("MFA secret was not returned in otpauth URI");
    }

    const verifyEnrollmentResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/mfa/enroll/verify",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enrollmentId: enrollmentPayload.enrollment.id,
        code: generateTotpCode(secret)
      }
    });
    expect(verifyEnrollmentResponse.statusCode).toBe(200);

    const updatePolicyResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/identity/mfa/policy",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        enabled: true,
        requiredRoles: ["admin"],
        stepUpTtlMinutes: 15,
        criticalActions: ["POST /agents"]
      }
    });
    expect(updatePolicyResponse.statusCode).toBe(200);
    expect(updatePolicyResponse.json().policy.enabled).toBe(true);

    const createWithoutStepUp = await app.inject({
      method: "POST",
      url: "/api/v1/agents",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        name: "MFA protected agent",
        model: "openai/gpt-4o-mini"
      }
    });
    expect(createWithoutStepUp.statusCode).toBe(403);
    expect(createWithoutStepUp.json().error).toBe("mfa_required");

    const challengeResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/mfa/challenge",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        intent: "POST /agents"
      }
    });
    expect(challengeResponse.statusCode).toBe(200);
    const challengePayload = challengeResponse.json();

    const verifyChallengeResponse = await app.inject({
      method: "POST",
      url: "/api/v1/identity/mfa/verify",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        challengeId: challengePayload.challengeId,
        code: generateTotpCode(secret)
      }
    });
    expect(verifyChallengeResponse.statusCode).toBe(200);
    const verified = verifyChallengeResponse.json();
    expect(verified.verified).toBe(true);
    expect(typeof verified.stepUpToken).toBe("string");

    const createWithStepUp = await app.inject({
      method: "POST",
      url: "/api/v1/agents",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret,
        "x-step-up-token": verified.stepUpToken
      },
      payload: {
        name: "MFA approved agent",
        model: "openai/gpt-4o-mini"
      }
    });
    expect(createWithStepUp.statusCode).toBe(201);
  });

  it("runs marketplace strict-gate publish lifecycle", async () => {
    const upsertPublisherResponse = await app.inject({
      method: "POST",
      url: "/api/v1/marketplace/publishers/me",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        displayName: "Integration Publisher"
      }
    });
    expect(upsertPublisherResponse.statusCode).toBe(201);

    const createSkillResponse = await app.inject({
      method: "POST",
      url: "/api/v1/marketplace/skills",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        slug: "invoice-ops",
        name: "Invoice Ops",
        description: "Invoice workflow operations",
        category: "finance"
      }
    });
    expect(createSkillResponse.statusCode).toBe(201);
    const skill = createSkillResponse.json().skill;

    const firstVersionResponse = await app.inject({
      method: "POST",
      url: `/api/v1/marketplace/skills/${skill.id}/versions`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        version: "1.0.0",
        manifest: {
          name: "invoice-ops",
          version: "1.0.0",
          permissions: {
            tools: ["http.get", "notes.echo"]
          }
        },
        signature: "gpg:integration-signature",
        artifactDigest: "sha256:integration-v1"
      }
    });
    expect(firstVersionResponse.statusCode).toBe(201);
    const firstVersion = firstVersionResponse.json().version;

    const publishBlockedResponse = await app.inject({
      method: "POST",
      url: `/api/v1/marketplace/skills/${skill.id}/publish`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        versionId: firstVersion.id
      }
    });
    expect(publishBlockedResponse.statusCode).toBe(409);
    expect(publishBlockedResponse.json().error).toBe("publisher_not_verified");

    const addKeyResponse = await app.inject({
      method: "POST",
      url: "/api/v1/marketplace/publishers/me/keys",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        algorithm: "gpg",
        armoredPublicKey: "-----BEGIN PGP PUBLIC KEY BLOCK-----\nabc123abc123abc123\n-----END PGP PUBLIC KEY BLOCK-----"
      }
    });
    expect(addKeyResponse.statusCode).toBe(201);

    const kycSessionResponse = await app.inject({
      method: "POST",
      url: "/api/v1/publishers/kyc/session",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {}
    });
    expect(kycSessionResponse.statusCode).toBe(201);
    const verification = kycSessionResponse.json().verification;

    const kycWebhookResponse = await app.inject({
      method: "POST",
      url: "/api/v1/publishers/kyc/webhook",
      headers: {
        "x-kyc-webhook-secret": kycSecret,
        "x-workspace-id": "default-user-test"
      },
      payload: {
        externalSessionId: verification.externalSessionId,
        status: "verified"
      }
    });
    expect(kycWebhookResponse.statusCode).toBe(200);
    expect(kycWebhookResponse.json().publisher.verificationStatus).toBe("verified");

    const secondVersionResponse = await app.inject({
      method: "POST",
      url: `/api/v1/marketplace/skills/${skill.id}/versions`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        version: "1.0.1",
        manifest: {
          name: "invoice-ops",
          version: "1.0.1",
          permissions: {
            tools: ["http.get", "notes.echo"]
          }
        },
        signature: "gpg:integration-signature-v2",
        artifactDigest: "sha256:integration-v2"
      }
    });
    expect(secondVersionResponse.statusCode).toBe(201);
    expect(secondVersionResponse.json().version.signatureVerified).toBe(true);
    expect(secondVersionResponse.json().scan.status).toBe("passed");
    const secondVersion = secondVersionResponse.json().version;

    const publishSuccessResponse = await app.inject({
      method: "POST",
      url: `/api/v1/marketplace/skills/${skill.id}/publish`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        versionId: secondVersion.id
      }
    });
    expect(publishSuccessResponse.statusCode).toBe(200);
    expect(publishSuccessResponse.json().skill.status).toBe("published");
    expect(typeof publishSuccessResponse.json().trustScore).toBe("number");

    const harnessResponse = await app.inject({
      method: "POST",
      url: "/api/v1/skills/harness/run",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        skillId: skill.id,
        versionId: secondVersion.id,
        scenario: "smoke-test",
        expectedTools: ["http.get"]
      }
    });
    expect(harnessResponse.statusCode).toBe(200);
    expect(harnessResponse.json().status).toBe("passed");

    const runtimeEventResponse = await app.inject({
      method: "POST",
      url: "/api/v1/marketplace/runtime/events",
      headers: {
        authorization: adminAuthHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        skillId: skill.id,
        versionId: secondVersion.id,
        event: "permission.denied",
        detail: "unknown-domain:api.evil.local"
      }
    });
    expect(runtimeEventResponse.statusCode).toBe(200);
    expect(Array.isArray(runtimeEventResponse.json().anomalies)).toBe(true);

    const detailsResponse = await app.inject({
      method: "GET",
      url: `/api/v1/marketplace/skills/${skill.id}`,
      headers: {
        authorization: authHeader
      }
    });
    expect(detailsResponse.statusCode).toBe(200);
    expect(Array.isArray(detailsResponse.json().versions)).toBe(true);
  });

  it("supports workflow dry-run and debug session stepping", async () => {
    const visualizeResponse = await app.inject({
      method: "POST",
      url: "/api/v1/workflows/visualize",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        format: "yaml",
        source:
          "name: debug-workflow\nversion: v1\nsteps:\n  - id: fetch\n    tool: http.get\n  - id: summarize\n    tool: notes.echo"
      }
    });
    expect(visualizeResponse.statusCode).toBe(200);
    expect(visualizeResponse.json().valid).toBe(true);
    expect(Array.isArray(visualizeResponse.json().graph.nodes)).toBe(true);
    expect(visualizeResponse.json().graph.nodes.length).toBe(2);
    expect(Array.isArray(visualizeResponse.json().graph.edges)).toBe(true);
    expect(visualizeResponse.json().graph.edges[0].type).toBe("default");

    const dryRunResponse = await app.inject({
      method: "POST",
      url: "/api/v1/workflows/dry-run",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        format: "yaml",
        source:
          "name: debug-workflow\nversion: v1\nsteps:\n  - id: fetch\n    tool: http.get\n  - id: summarize\n    tool: notes.echo"
      }
    });
    expect(dryRunResponse.statusCode).toBe(200);
    expect(dryRunResponse.json().valid).toBe(true);
    expect(dryRunResponse.json().steps.length).toBe(2);

    const createSessionResponse = await app.inject({
      method: "POST",
      url: "/api/v1/workflows/debug/session",
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {
        format: "yaml",
        source:
          "name: debug-workflow\nversion: v1\nsteps:\n  - id: fetch\n    tool: http.get\n  - id: summarize\n    tool: notes.echo",
        breakpoints: ["fetch"]
      }
    });
    expect(createSessionResponse.statusCode).toBe(201);
    const sessionId = createSessionResponse.json().session.id as string;

    const firstStepResponse = await app.inject({
      method: "POST",
      url: `/api/v1/workflows/debug/${sessionId}/step`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {}
    });
    expect(firstStepResponse.statusCode).toBe(200);
    expect(firstStepResponse.json().session.status).toBe("paused");
    expect(firstStepResponse.json().event.status).toBe("breakpoint");

    const secondStepResponse = await app.inject({
      method: "POST",
      url: `/api/v1/workflows/debug/${sessionId}/step`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {}
    });
    expect(secondStepResponse.statusCode).toBe(200);
    expect(secondStepResponse.json().event.status).toBe("executed");

    const abortResponse = await app.inject({
      method: "POST",
      url: `/api/v1/workflows/debug/${sessionId}/abort`,
      headers: {
        authorization: authHeader,
        "x-csrf-token": csrfSecret
      },
      payload: {}
    });
    expect(abortResponse.statusCode).toBe(200);
    expect(abortResponse.json().session.status).toBe("aborted");
  });

  it("accepts BlueBubbles webhook with valid secret", async () => {
    const unauthorizedResponse = await app.inject({
      method: "POST",
      url: "/hooks/bluebubbles",
      payload: {
        event: "message",
        message: {
          id: "BB-invalid",
          text: "hello",
          senderId: "u1",
          chatId: "c1"
        }
      }
    });
    expect(unauthorizedResponse.statusCode).toBe(401);

    const acceptedResponse = await app.inject({
      method: "POST",
      url: "/hooks/bluebubbles",
      headers: {
        "x-bluebubbles-secret": blueBubblesSecret
      },
      payload: {
        event: "message",
        message: {
          id: "BB-ok",
          text: "hello",
          senderId: "u1",
          chatId: "c1"
        }
      }
    });
    expect(acceptedResponse.statusCode).toBe(202);
    expect(acceptedResponse.json().accepted).toBe(true);
  });

  it("accepts Slack/WhatsApp/Telegram webhooks with valid secrets", async () => {
    const whatsappResponse = await app.inject({
      method: "POST",
      url: "/hooks/whatsapp",
      headers: {
        "x-whatsapp-secret": whatsappSecret
      },
      payload: {
        event: "messages.upsert",
        messages: [
          {
            id: "wa-1",
            from: "15550001111",
            text: "hello from whatsapp"
          }
        ]
      }
    });
    expect(whatsappResponse.statusCode).toBe(202);
    expect(whatsappResponse.json().accepted).toBe(true);

    const slackResponse = await app.inject({
      method: "POST",
      url: "/hooks/slack",
      headers: {
        "x-slack-secret": slackSecret
      },
      payload: {
        type: "event_callback",
        event: {
          type: "message",
          user: "U123",
          channel: "C123",
          text: "hello slack",
          event_ts: "1710000000.0001"
        }
      }
    });
    expect(slackResponse.statusCode).toBe(202);
    expect(slackResponse.json().accepted).toBe(true);

    const telegramResponse = await app.inject({
      method: "POST",
      url: "/hooks/telegram",
      headers: {
        "x-telegram-secret": telegramSecret
      },
      payload: {
        update_id: 1001,
        message: {
          message_id: 2002,
          text: "hello telegram",
          from: {
            id: 123
          },
          chat: {
            id: 456
          }
        }
      }
    });
    expect(telegramResponse.statusCode).toBe(202);
    expect(telegramResponse.json().accepted).toBe(true);
  });

  it("enforces signature and replay protection for agent webhook", async () => {
    const unauthorizedResponse = await app.inject({
      method: "POST",
      url: "/hooks/agent",
      payload: {
        traceId: "trace-invalid",
        event: "tool.completed"
      }
    });
    expect(unauthorizedResponse.statusCode).toBe(401);

    const firstResponse = await app.inject({
      method: "POST",
      url: "/hooks/agent",
      headers: {
        "x-agent-webhook-secret": agentSecret,
        "x-webhook-id": "agent-webhook-1"
      },
      payload: {
        traceId: "trace-agent-1",
        event: "callback",
        status: "completed"
      }
    });
    expect(firstResponse.statusCode).toBe(202);
    expect(firstResponse.json().accepted).toBe(true);

    const replayResponse = await app.inject({
      method: "POST",
      url: "/hooks/agent",
      headers: {
        "x-agent-webhook-secret": agentSecret,
        "x-webhook-id": "agent-webhook-1"
      },
      payload: {
        traceId: "trace-agent-1",
        event: "callback",
        status: "completed"
      }
    });
    expect(replayResponse.statusCode).toBe(409);
    expect(replayResponse.json().error).toBe("replay_detected");
  });
});
