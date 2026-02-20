import { describe, expect, it } from "vitest";

import { WebchatAdapter } from "../../src/adapter.js";

describe("WebchatAdapter", () => {
  it("parses and emits raw inbound messages", async () => {
    const adapter = new WebchatAdapter();
    await adapter.connect();

    let receivedContent = "";
    adapter.onMessage((envelope) => {
      receivedContent = envelope.content;
    });

    const envelope = await adapter.receiveRawMessage(
      JSON.stringify({
        userId: "u-1",
        content: "  hello from ws  ",
        sessionId: "s-1"
      })
    );

    expect(envelope.userId).toBe("u-1");
    expect(envelope.content).toBe("hello from ws");
    expect(receivedContent).toBe("hello from ws");
  });

  it("tracks outbound frames for message and stream chunks", async () => {
    const adapter = new WebchatAdapter();
    await adapter.connect();

    await adapter.sendMessage({
      channel: "webchat",
      userId: "assistant",
      content: "Hello there",
      sessionId: "s-2"
    });
    adapter.sendStreamChunk({
      traceId: "trace-1",
      sessionId: "s-2",
      chunk: "partial",
      done: false
    });

    const frames = adapter.getStreamFrames();
    expect(frames).toHaveLength(2);
    expect(frames[0]?.event).toBe("message");
    expect(frames[1]?.event).toBe("stream");
  });

  it("rejects invalid inbound payload", async () => {
    const adapter = new WebchatAdapter();
    await adapter.connect();

    await expect(
      adapter.receiveRawMessage({
        userId: "u-1",
        content: 123
      })
    ).rejects.toThrow("content");
  });
});
