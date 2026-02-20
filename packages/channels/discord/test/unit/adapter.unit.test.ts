import { describe, expect, it } from "vitest";

import { DiscordAdapter } from "../../src/adapter.js";

describe("DiscordAdapter", () => {
  it("normalizes inbound messages and emits envelope", async () => {
    const adapter = new DiscordAdapter();
    await adapter.connect();

    let captured = "";
    adapter.onMessage((envelope) => {
      captured = envelope.content;
    });

    const envelope = await adapter.receiveDiscordMessage({
      id: "msg-1",
      content: "  hello discord  ",
      channelId: "channel-1",
      author: {
        id: "user-1"
      }
    });

    expect(envelope?.channel).toBe("discord");
    expect(envelope?.userId).toBe("user-1");
    expect(envelope?.sessionId).toBe("channel-1");
    expect(envelope?.content).toBe("hello discord");
    expect(captured).toBe("hello discord");
  });

  it("queues outbound messages and stream chunks", async () => {
    const adapter = new DiscordAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "discord",
      userId: "assistant",
      content: "Done",
      metadata: {
        channelId: "channel-2",
        threadId: "thread-2"
      }
    });

    adapter.sendStreamChunk({
      channelId: "channel-2",
      traceId: "trace-2",
      chunk: "streaming",
      done: true
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(2);
    expect(outbound[0]?.channelId).toBe("channel-2");
    expect(outbound[0]?.threadId).toBe("thread-2");
    expect(outbound[1]?.metadata).toMatchObject({
      traceId: "trace-2",
      stream: true,
      done: true
    });
  });

  it("builds and parses approval components", async () => {
    const adapter = new DiscordAdapter();
    await adapter.connect();

    const components = adapter.buildApprovalComponents({
      approvalId: "appr-7"
    });
    const payload = adapter.toComponentPayload(components);
    expect(payload).toHaveLength(1);
    expect(payload[0]).toHaveLength(2);

    const approved = adapter.parseApprovalInteraction({
      data: {
        custom_id: "approval:approved:appr-7"
      }
    });
    const rejected = adapter.parseApprovalInteraction({
      data: {
        custom_id: "approval:rejected:appr-7"
      }
    });

    expect(approved).toEqual({
      approvalId: "appr-7",
      decision: "approved"
    });
    expect(rejected).toEqual({
      approvalId: "appr-7",
      decision: "rejected"
    });
  });
});
