import { describe, expect, it } from "vitest";

import { InMemoryWorkspaceStore, WorkspaceAccessError } from "../../src/workspaces/store.js";

describe("InMemoryWorkspaceStore", () => {
  it("prevents removing the last owner", async () => {
    const store = new InMemoryWorkspaceStore();
    const { workspace } = await store.createWorkspace({
      name: "Ops",
      ownerUserId: "owner-1"
    });

    await expect(
      store.removeMember({
        workspaceId: workspace.id,
        targetUserId: "owner-1",
        removedByUserId: "owner-1"
      })
    ).rejects.toThrowError(WorkspaceAccessError);
  });

  it("allows owner to update a member role and remove member", async () => {
    const store = new InMemoryWorkspaceStore();
    const { workspace } = await store.createWorkspace({
      name: "Ops",
      ownerUserId: "owner-1"
    });
    const invite = await store.createInvite({
      workspaceId: workspace.id,
      email: "member@example.com",
      role: "viewer",
      createdByUserId: "owner-1"
    });
    await store.acceptInvite({
      inviteId: invite.id,
      userId: "member-1",
      email: "member@example.com"
    });

    const promoted = await store.updateMemberRole({
      workspaceId: workspace.id,
      targetUserId: "member-1",
      role: "admin",
      updatedByUserId: "owner-1"
    });
    expect(promoted.role).toBe("admin");

    const removed = await store.removeMember({
      workspaceId: workspace.id,
      targetUserId: "member-1",
      removedByUserId: "owner-1"
    });
    expect(removed).toBe(true);
  });

  it("rejects stale shared agent config update version", async () => {
    const store = new InMemoryWorkspaceStore();
    const { workspace } = await store.createWorkspace({
      name: "Ops",
      ownerUserId: "owner-1"
    });
    const first = await store.updateSharedAgentConfig(workspace.id, "owner-1", {
      model: "openai/gpt-4o-mini"
    });

    await expect(
      store.updateSharedAgentConfig(
        workspace.id,
        "owner-1",
        {
          model: "anthropic/claude-sonnet-4-6"
        },
        first.updatedAtMs - 1
      )
    ).rejects.toThrowError(WorkspaceAccessError);
  });
});
