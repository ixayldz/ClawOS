import { describe, expect, it } from "vitest";

import { TelegramAdapter } from "../../src/adapter.js";

describe("TelegramAdapter", () => {
  it("normalizes and emits inbound telegram updates", async () => {
    const adapter = new TelegramAdapter();
    await adapter.connect();

    let capturedContent = "";
    adapter.onMessage((envelope) => {
      capturedContent = envelope.content;
    });

    const envelope = await adapter.receiveUpdate({
      message: {
        message_id: 123,
        text: "  hello from telegram  ",
        from: {
          id: 999
        },
        chat: {
          id: -100123
        }
      }
    });

    expect(envelope?.channel).toBe("telegram");
    expect(envelope?.userId).toBe("999");
    expect(envelope?.sessionId).toBe("-100123");
    expect(envelope?.content).toBe("hello from telegram");
    expect(capturedContent).toBe("hello from telegram");
  });

  it("queues outbound messages and stream chunks", async () => {
    const adapter = new TelegramAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "telegram",
      userId: "assistant",
      content: "Operation complete",
      sessionId: "-100123"
    });

    adapter.sendStreamChunk({
      chatId: "-100123",
      traceId: "trace-telegram",
      chunk: "chunk-1",
      done: true
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(2);
    expect(outbound[0]?.chatId).toBe("-100123");
    expect(outbound[1]?.metadata).toMatchObject({
      traceId: "trace-telegram",
      stream: true,
      done: true
    });
  });

  it("builds and parses approval callbacks", async () => {
    const adapter = new TelegramAdapter();
    await adapter.connect();

    const keyboard = adapter.buildApprovalKeyboard({
      approvalId: "appr-1"
    });
    expect(keyboard).toBeDefined();

    const approved = adapter.parseApprovalCallback({
      callback_query: {
        data: "approval:approved:appr-1"
      }
    });
    const rejected = adapter.parseApprovalCallback({
      callback_query: {
        data: "approval:rejected:appr-1"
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
