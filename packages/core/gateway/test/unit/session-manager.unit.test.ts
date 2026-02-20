import { describe, expect, it } from "vitest";

import { SessionManager } from "../../src/session/manager.js";
import { InMemorySessionStore } from "../../src/session/store.js";

describe("SessionManager", () => {
  it("reuses an active session for the same user and workspace", async () => {
    const manager = new SessionManager(new InMemorySessionStore());

    const first = await manager.resolveSession({
      workspaceId: "workspace-a",
      userId: "user-a",
      channel: "webchat"
    });

    const second = await manager.resolveSession({
      workspaceId: "workspace-a",
      userId: "user-a",
      channel: "webchat",
      sessionId: first.id
    });

    expect(second.id).toBe(first.id);
  });

  it("does not reuse a session across different workspaces", async () => {
    const manager = new SessionManager(new InMemorySessionStore());

    const first = await manager.resolveSession({
      workspaceId: "workspace-a",
      userId: "user-a",
      channel: "webchat"
    });

    const second = await manager.resolveSession({
      workspaceId: "workspace-b",
      userId: "user-a",
      channel: "webchat",
      sessionId: first.id
    });

    expect(second.id).not.toBe(first.id);
    expect(second.workspaceId).toBe("workspace-b");
  });
});
