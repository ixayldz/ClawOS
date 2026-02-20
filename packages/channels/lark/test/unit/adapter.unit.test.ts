import { describe, expect, it } from "vitest";

import { LarkAdapter } from "../../src/adapter.js";

describe("LarkAdapter", () => {
  it("normalizes inbound lark messages and emits envelopes", async () => {
    const adapter = new LarkAdapter();
    await adapter.connect();

    let captured = "";
    adapter.onMessage((envelope) => {
      captured = envelope.content;
    });

    const envelope = await adapter.receiveEvent({
      header: {
        event_type: "im.message.receive_v1",
        event_id: "evt-1"
      },
      event: {
        sender: {
          sender_id: {
            open_id: "ou_123"
          }
        },
        message: {
          message_id: "om_1",
          chat_id: "oc_1",
          message_type: "text",
          content: JSON.stringify({
            text: "  hello from lark "
          })
        }
      }
    });

    expect(envelope?.channel).toBe("lark");
    expect(envelope?.content).toBe("hello from lark");
    expect(envelope?.sessionId).toBe("oc_1");
    expect(captured).toBe("hello from lark");
  });

  it("queues outbound messages with chat metadata", async () => {
    const adapter = new LarkAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "lark",
      userId: "assistant",
      content: "operation done",
      metadata: {
        chatId: "oc_1",
        replyToMessageId: "om_1"
      }
    });

    const outbound = adapter.getOutboundMessages();
    expect(outbound).toHaveLength(1);
    expect(outbound[0]?.chatId).toBe("oc_1");
    expect(outbound[0]?.replyToMessageId).toBe("om_1");
  });

  it("parses approval command formats", async () => {
    const adapter = new LarkAdapter();
    await adapter.connect();

    expect(adapter.parseApprovalCommand("/approve appr_1")).toEqual({
      approvalId: "appr_1",
      decision: "approved"
    });
    expect(adapter.parseApprovalCommand("approval:rejected:appr_2")).toEqual({
      approvalId: "appr_2",
      decision: "rejected"
    });
  });
});
