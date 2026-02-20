import { describe, expect, it } from "vitest";

import { SlackAdapter } from "../../src/adapter.js";

describe("SlackAdapter", () => {
  it("normalizes and emits inbound slack events", async () => {
    const adapter = new SlackAdapter();
    await adapter.connect();

    let capturedContent = "";
    adapter.onMessage((envelope) => {
      capturedContent = envelope.content;
    });

    const envelope = await adapter.receiveSlackEvent({
      event: {
        user: "U123",
        text: "  hello from slack  ",
        channel: "C42",
        thread_ts: "1710000.000001"
      }
    });

    expect(envelope.channel).toBe("slack");
    expect(envelope.userId).toBe("U123");
    expect(envelope.content).toBe("hello from slack");
    expect(envelope.sessionId).toBe("1710000.000001");
    expect(envelope.metadata?.channelId).toBe("C42");
    expect(capturedContent).toBe("hello from slack");
  });

  it("queues outbound messages with channel and thread metadata", async () => {
    const adapter = new SlackAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "slack",
      userId: "assistant",
      content: "Operation finished",
      metadata: {
        channelId: "C777",
        threadTs: "1711000.000002",
        traceId: "trace-1"
      }
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(1);
    expect(outbound[0]?.channel).toBe("C777");
    expect(outbound[0]?.threadTs).toBe("1711000.000002");
    expect(outbound[0]?.text).toBe("Operation finished");
  });

  it("queues stream chunks with stream metadata", async () => {
    const adapter = new SlackAdapter();
    await adapter.connect();

    adapter.sendStreamChunk({
      channelId: "Cstream",
      traceId: "trace-stream",
      chunk: "delta text",
      done: true,
      threadTs: "1712000.000003"
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(1);
    expect(outbound[0]?.channel).toBe("Cstream");
    expect(outbound[0]?.threadTs).toBe("1712000.000003");
    expect(outbound[0]?.metadata).toMatchObject({
      traceId: "trace-stream",
      stream: true,
      done: true
    });
  });

  it("builds and parses approval actions", async () => {
    const adapter = new SlackAdapter();
    await adapter.connect();

    const blocks = adapter.buildApprovalBlocks({
      approvalId: "appr-42",
      reason: "Delete operation requested",
      traceId: "trace-42"
    });
    expect(blocks).toHaveLength(2);

    const approved = adapter.parseApprovalAction({
      actions: [{ action_id: "approval:approved:appr-42" }]
    });
    const rejected = adapter.parseApprovalAction({
      actions: [{ action_id: "approval:rejected:appr-42" }]
    });

    expect(approved).toEqual({
      approvalId: "appr-42",
      decision: "approved"
    });
    expect(rejected).toEqual({
      approvalId: "appr-42",
      decision: "rejected"
    });
  });

  it("returns null for unsupported approval payloads", async () => {
    const adapter = new SlackAdapter();
    await adapter.connect();

    const result = adapter.parseApprovalAction({
      actions: [{ action_id: "something:else:123" }]
    });

    expect(result).toBeNull();
  });
});
