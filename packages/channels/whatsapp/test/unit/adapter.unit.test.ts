import { describe, expect, it } from "vitest";

import type {
  WhatsAppConnectionUpdateLike,
  WhatsAppMessagesUpsertLike,
  WhatsAppSocketLike
} from "../../src/adapter.js";
import { WhatsAppAdapter, normalizeWhatsAppEnvelope } from "../../src/adapter.js";

type ConnectionUpdateHandler = (payload: WhatsAppConnectionUpdateLike) => void;
type UpsertHandler = (payload: WhatsAppMessagesUpsertLike) => void;

function createMockSocket(): {
  socket: WhatsAppSocketLike;
  sent: Array<{ jid: string; payload: Record<string, unknown> }>;
  emitConnectionUpdate: (payload: WhatsAppConnectionUpdateLike) => void;
  emitUpsert: (payload: WhatsAppMessagesUpsertLike) => void;
} {
  const connectionHandlers: ConnectionUpdateHandler[] = [];
  const upsertHandlers: UpsertHandler[] = [];
  const sent: Array<{ jid: string; payload: Record<string, unknown> }> = [];

  const socket: WhatsAppSocketLike = {
    ev: {
      on(event, listener) {
        if (event === "connection.update") {
          connectionHandlers.push(listener as ConnectionUpdateHandler);
          return;
        }

        upsertHandlers.push(listener as UpsertHandler);
      }
    },
    async sendMessage(jid, payload) {
      sent.push({ jid, payload });
    }
  };

  return {
    socket,
    sent,
    emitConnectionUpdate(payload) {
      for (const handler of connectionHandlers) {
        handler(payload);
      }
    },
    emitUpsert(payload) {
      for (const handler of upsertHandlers) {
        handler(payload);
      }
    }
  };
}

describe("WhatsAppAdapter", () => {
  it("normalizes text message envelopes", () => {
    const envelope = normalizeWhatsAppEnvelope({
      key: {
        remoteJid: "15550001111@s.whatsapp.net",
        id: "msg-1"
      },
      message: {
        conversation: "  hello from wa  "
      }
    });

    expect(envelope).not.toBeNull();
    expect(envelope?.channel).toBe("whatsapp");
    expect(envelope?.sessionId).toBe("15550001111@s.whatsapp.net");
    expect(envelope?.content).toBe("hello from wa");
    expect(envelope?.metadata?.messageType).toBe("text");
  });

  it("processes inbound upserts and emits normalized envelopes", async () => {
    const adapter = new WhatsAppAdapter();
    await adapter.connect();

    let lastContent = "";
    adapter.onMessage((envelope) => {
      lastContent = envelope.content;
    });

    const envelopes = await adapter.receiveBaileysUpsert({
      type: "notify",
      messages: [
        {
          key: {
            remoteJid: "15550002222@s.whatsapp.net",
            participant: "15550002222@s.whatsapp.net",
            id: "msg-2"
          },
          message: {
            extendedTextMessage: {
              text: "  ping from thread  "
            }
          },
          messageTimestamp: 1711111111
        }
      ]
    });

    expect(envelopes).toHaveLength(1);
    expect(envelopes[0]?.content).toBe("ping from thread");
    expect(lastContent).toBe("ping from thread");
    expect(adapter.getInboundMessages()).toHaveLength(1);
  });

  it("downloads media when downloader is configured", async () => {
    const downloaderCalls: string[] = [];
    const adapter = new WhatsAppAdapter({
      mediaDownloader: async (_message, mediaType) => {
        downloaderCalls.push(mediaType);
        return new Uint8Array([1, 2, 3, 4]);
      }
    });
    await adapter.connect();

    await adapter.receiveBaileysUpsert({
      type: "notify",
      messages: [
        {
          key: {
            remoteJid: "15550003333@s.whatsapp.net",
            id: "msg-media"
          },
          message: {
            imageMessage: {
              caption: "invoice image"
            }
          }
        }
      ]
    });

    expect(downloaderCalls).toEqual(["image"]);
    expect(adapter.getMediaDownloads()).toHaveLength(1);
    expect(adapter.getMediaDownloads()[0]).toMatchObject({
      jid: "15550003333@s.whatsapp.net",
      mediaType: "image",
      byteLength: 4
    });
  });

  it("binds socket events for connection updates and outbound sends", async () => {
    const adapter = new WhatsAppAdapter();
    const mock = createMockSocket();

    await adapter.connect();
    adapter.bindSocket(mock.socket);

    mock.emitConnectionUpdate({ connection: "connecting" });
    expect(adapter.getConnectionState()).toBe("connecting");

    mock.emitConnectionUpdate({ qr: "qr-payload" });
    expect(adapter.getConnectionState()).toBe("qr");

    mock.emitConnectionUpdate({ connection: "open" });
    expect(adapter.getConnectionState()).toBe("connected");

    await adapter.sendMessage({
      channel: "whatsapp",
      userId: "ignored-user-id",
      sessionId: "15550004444@s.whatsapp.net",
      content: "reply message"
    });

    await adapter.sendMedia({
      jid: "15550004444@s.whatsapp.net",
      mediaType: "document",
      media: { url: "https://example.com/file.pdf" },
      fileName: "file.pdf",
      mimeType: "application/pdf",
      caption: "latest report"
    });

    expect(mock.sent).toHaveLength(2);
    expect(mock.sent[0]).toMatchObject({
      jid: "15550004444@s.whatsapp.net",
      payload: { text: "reply message" }
    });
    expect(mock.sent[1]?.payload).toMatchObject({
      document: { url: "https://example.com/file.pdf" },
      fileName: "file.pdf",
      mimetype: "application/pdf",
      caption: "latest report"
    });
    expect(adapter.getOutboundMessages()).toHaveLength(2);
  });

  it("routes socket upsert events through the adapter", async () => {
    const adapter = new WhatsAppAdapter();
    const mock = createMockSocket();

    await adapter.connect();
    adapter.bindSocket(mock.socket);

    mock.emitUpsert({
      type: "notify",
      messages: [
        {
          key: {
            remoteJid: "15550005555@s.whatsapp.net",
            id: "msg-socket"
          },
          message: {
            conversation: "hello from socket"
          }
        }
      ]
    });

    expect(adapter.getInboundMessages()).toHaveLength(1);
    expect(adapter.getInboundMessages()[0]?.content).toBe("hello from socket");
  });
});
