import { describe, expect, it } from "vitest";

import { InMemoryApprovalStore } from "../../src/approval/store.js";

describe("InMemoryApprovalStore", () => {
  it("isolates approvals by workspace", async () => {
    const store = new InMemoryApprovalStore();
    const a = await store.create({
      traceId: "trace-a",
      action: "fs.delete",
      reason: "destructive",
      workspaceId: "workspace-a",
      userId: "user-a",
      sessionId: "session-a",
      toolCall: {
        name: "fs.delete",
        input: {
          path: "/tmp/a.txt"
        }
      },
      requestPayload: {
        channel: "webchat"
      },
      ttlMinutes: 30
    });
    const b = await store.create({
      traceId: "trace-b",
      action: "fs.delete",
      reason: "destructive",
      workspaceId: "workspace-b",
      userId: "user-a",
      sessionId: "session-b",
      toolCall: {
        name: "fs.delete",
        input: {
          path: "/tmp/b.txt"
        }
      },
      requestPayload: {
        channel: "webchat"
      },
      ttlMinutes: 30
    });

    const listA = await store.list("workspace-a");
    expect(listA.map((approval) => approval.id)).toContain(a.id);
    expect(listA.map((approval) => approval.id)).not.toContain(b.id);
    expect(await store.get("workspace-b", a.id)).toBeNull();
  });

  it("only allows decisions within the same workspace", async () => {
    const store = new InMemoryApprovalStore();
    const approval = await store.create({
      traceId: "trace-c",
      action: "fs.delete",
      reason: "destructive",
      workspaceId: "workspace-c",
      userId: "user-c",
      sessionId: "session-c",
      toolCall: {
        name: "fs.delete",
        input: {
          path: "/tmp/c.txt"
        }
      },
      requestPayload: {
        channel: "webchat"
      },
      ttlMinutes: 30
    });

    expect(await store.decide("workspace-z", approval.id, "approved", "user-c")).toBeNull();

    const decided = await store.decide("workspace-c", approval.id, "approved", "user-c");
    expect(decided?.status).toBe("approved");
    expect(decided?.decidedBy).toBe("user-c");
  });
});
