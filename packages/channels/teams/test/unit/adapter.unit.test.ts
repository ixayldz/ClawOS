import { describe, expect, it } from "vitest";

import { TeamsAdapter } from "../../src/adapter.js";

describe("TeamsAdapter", () => {
  it("normalizes inbound activities and emits messages", async () => {
    const adapter = new TeamsAdapter();
    await adapter.connect();

    let captured = "";
    adapter.onMessage((envelope) => {
      captured = envelope.content;
    });

    const envelope = await adapter.receiveActivity({
      type: "message",
      id: "activity-1",
      text: "  hello from teams ",
      from: {
        id: "user-1"
      },
      conversation: {
        id: "conversation-1",
        tenantId: "tenant-1"
      }
    });

    expect(envelope?.channel).toBe("teams");
    expect(envelope?.content).toBe("hello from teams");
    expect(envelope?.sessionId).toBe("conversation-1");
    expect(captured).toBe("hello from teams");
  });

  it("queues outbound messages with conversation metadata", async () => {
    const adapter = new TeamsAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "teams",
      userId: "assistant",
      content: "Operation done",
      metadata: {
        conversationId: "conversation-1",
        replyToId: "activity-1"
      }
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(1);
    expect(outbound[0]?.conversationId).toBe("conversation-1");
    expect(outbound[0]?.replyToId).toBe("activity-1");
  });

  it("builds and parses approval actions", async () => {
    const adapter = new TeamsAdapter();
    await adapter.connect();

    const card = adapter.buildApprovalCard({
      approvalId: "appr-1",
      reason: "Delete request",
      traceId: "trace-1"
    });
    const actions = card.actions as Array<Record<string, unknown>>;
    expect(actions).toHaveLength(2);

    const approved = adapter.parseApprovalAction({
      type: "message",
      value: {
        approvalId: "appr-1",
        approvalAction: "approved"
      }
    });
    const rejected = adapter.parseApprovalAction({
      type: "message",
      value: {
        actionId: "approval:rejected:appr-1"
      }
    });

    expect(approved).toEqual({
      approvalId: "appr-1",
      decision: "approved"
    });
    expect(rejected).toEqual({
      approvalId: "appr-1",
      decision: "rejected"
    });
  });
});
