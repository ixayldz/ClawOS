import { describe, expect, it } from "vitest";

import { IosMessageAdapter } from "../../src/adapter.js";

describe("IosMessageAdapter", () => {
  it("normalizes inbound BlueBubbles payloads", async () => {
    const adapter = new IosMessageAdapter();
    await adapter.connect();

    let captured = "";
    adapter.onMessage((envelope) => {
      captured = envelope.content;
    });

    const envelope = await adapter.receiveWebhookMessage({
      guid: "BB-1",
      text: "  hello from iphone ",
      senderId: "user-imessage",
      chatGuid: "chat-001"
    });

    expect(envelope?.channel).toBe("imessage");
    expect(envelope?.sessionId).toBe("chat-001");
    expect(envelope?.content).toBe("hello from iphone");
    expect(captured).toBe("hello from iphone");
  });

  it("queues outbound messages and stream chunks", async () => {
    const adapter = new IosMessageAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "imessage",
      userId: "assistant",
      sessionId: "chat-001",
      content: "Operation completed"
    });
    adapter.sendStreamChunk({
      chatGuid: "chat-001",
      traceId: "trace-001",
      chunk: "chunk-1",
      done: true
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(2);
    expect(outbound[0]?.chatGuid).toBe("chat-001");
    expect(outbound[1]?.metadata).toMatchObject({
      traceId: "trace-001",
      stream: true,
      done: true
    });
  });

  it("builds and parses approval commands", async () => {
    const adapter = new IosMessageAdapter();
    await adapter.connect();

    const message = adapter.buildApprovalMessage({
      approvalId: "appr-123",
      reason: "Delete operation needs approval"
    });
    expect(message).toContain("approval:approved:appr-123");

    const approved = adapter.parseApprovalMessage("approval:approved:appr-123");
    const rejected = adapter.parseApprovalMessage("approval:rejected:appr-123");

    expect(approved).toEqual({
      approvalId: "appr-123",
      decision: "approved"
    });
    expect(rejected).toEqual({
      approvalId: "appr-123",
      decision: "rejected"
    });
  });
});

