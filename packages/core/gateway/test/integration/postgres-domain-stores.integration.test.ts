import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PostgresAgentStore } from "../../src/agents/store.js";
import { PostgresApprovalStore } from "../../src/approval/store.js";
import { PostgresPolicyRuleStore } from "../../src/policy/store.js";
import { PostgresWorkspaceStore, WorkspaceAccessError } from "../../src/workspaces/store.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIfPostgres = testDatabaseUrl ? describe : describe.skip;

describeIfPostgres("postgres domain stores", () => {
  const workspaceId = `workspace-store-${Date.now().toString(16)}`;
  const userId = "postgres-domain-user";
  const sessionId = `session-${Date.now().toString(16)}`;
  let agentStore: PostgresAgentStore;
  let approvalStore: PostgresApprovalStore;
  let policyRuleStore: PostgresPolicyRuleStore;
  let workspaceStore: PostgresWorkspaceStore;
  let createdAgentId = "";

  beforeAll(async () => {
    agentStore = new PostgresAgentStore({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
    approvalStore = new PostgresApprovalStore({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
    policyRuleStore = new PostgresPolicyRuleStore({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
    workspaceStore = new PostgresWorkspaceStore({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
  });

  afterAll(async () => {
    if (createdAgentId) {
      await agentStore.delete(workspaceId, createdAgentId);
    }
    await Promise.all([
      agentStore.close(),
      approvalStore.close(),
      policyRuleStore.close(),
      workspaceStore.close()
    ]);
  });

  it("persists and updates agents", async () => {
    const created = await agentStore.create(workspaceId, {
      name: "Postgres Agent",
      model: "openai/gpt-4o-mini",
      config: {
        region: "us"
      }
    });
    createdAgentId = created.id;

    const listed = await agentStore.list(workspaceId, {
      limit: 10
    });
    expect(listed.agents.some((agent) => agent.id === created.id)).toBe(true);

    const updated = await agentStore.update(workspaceId, created.id, {
      status: "paused",
      model: "openai/gpt-4.1-mini"
    });
    expect(updated?.status).toBe("paused");
    expect(updated?.model).toBe("openai/gpt-4.1-mini");
  });

  it("persists policy rules and evaluates them", async () => {
    const rule = await policyRuleStore.upsert({
      name: "deny delete off-hours",
      action: "deny",
      reason: "Delete blocked",
      priority: 10,
      enabled: true,
      match: {
        toolNameContains: "fs.delete",
        outsideBusinessHours: true
      }
    });

    const evaluated = await policyRuleStore.evaluate({
      toolName: "fs.delete",
      content: "delete logs",
      channel: "webchat",
      role: "admin",
      outsideBusinessHours: true
    });
    expect(evaluated?.ruleId).toBe(rule.id);
    expect(evaluated?.action).toBe("deny");

    const removed = await policyRuleStore.remove(rule.id);
    expect(removed).toBe(true);
  });

  it("persists approvals and decisions", async () => {
    const created = await approvalStore.create({
      traceId: `trace-${Date.now().toString(16)}`,
      action: "fs.delete",
      reason: "destructive action",
      workspaceId,
      userId,
      sessionId,
      toolCall: {
        name: "fs.delete",
        input: {
          path: "/tmp/test.txt"
        }
      },
      requestPayload: {
        channel: "webchat"
      },
      ttlMinutes: 30
    });

    const pending = await approvalStore.list(workspaceId, "pending");
    expect(pending.some((approval) => approval.id === created.id)).toBe(true);

    const decided = await approvalStore.decide(workspaceId, created.id, "approved", userId);
    expect(decided?.status).toBe("approved");
    expect(decided?.decidedBy).toBe(userId);
  });

  it("persists workspaces, invites and shared config updates", async () => {
    const ownerUserId = `owner-${Date.now().toString(16)}`;
    const invitedUserId = `invited-${Date.now().toString(16)}`;
    const inviteEmail = `${invitedUserId}@example.com`;

    const created = await workspaceStore.createWorkspace({
      name: "Postgres Workspace",
      ownerUserId
    });
    const workspaceId = created.workspace.id;
    expect(created.membership.role).toBe("owner");

    const listed = await workspaceStore.listByUser(ownerUserId);
    expect(listed.some((workspace) => workspace.id === workspaceId)).toBe(true);

    const invite = await workspaceStore.createInvite({
      workspaceId,
      email: inviteEmail,
      role: "viewer",
      createdByUserId: ownerUserId,
      ttlMinutes: 30
    });
    expect(invite.status).toBe("pending");

    const accepted = await workspaceStore.acceptInvite({
      inviteId: invite.id,
      userId: invitedUserId,
      email: inviteEmail
    });
    expect(accepted.membership.role).toBe("viewer");

    const firstConfig = await workspaceStore.updateSharedAgentConfig(
      workspaceId,
      ownerUserId,
      {
        defaultModel: "openai/gpt-4o-mini"
      }
    );
    expect(firstConfig.updatedAtMs).toBeGreaterThan(0);

    await expect(
      workspaceStore.updateSharedAgentConfig(
        workspaceId,
        ownerUserId,
        {
          defaultModel: "openai/gpt-4.1-mini"
        },
        firstConfig.updatedAtMs - 1
      )
    ).rejects.toThrowError(WorkspaceAccessError);

    const promoted = await workspaceStore.updateMemberRole({
      workspaceId,
      targetUserId: invitedUserId,
      role: "admin",
      updatedByUserId: ownerUserId
    });
    expect(promoted.role).toBe("admin");

    const removed = await workspaceStore.removeMember({
      workspaceId,
      targetUserId: invitedUserId,
      removedByUserId: ownerUserId
    });
    expect(removed).toBe(true);
  });
});
