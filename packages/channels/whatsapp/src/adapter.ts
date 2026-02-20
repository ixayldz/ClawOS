import { BaseChannelAdapter } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";
import { normalizeEnvelope } from "@clawos/channel-shared";

export type WhatsAppConnectionState = "disconnected" | "connecting" | "connected" | "qr";

export type WhatsAppMediaType = "image" | "video" | "audio" | "document";

export interface WhatsAppConnectionUpdateLike {
  connection?: "open" | "close" | "connecting";
  qr?: string;
  lastDisconnect?: {
    error?: unknown;
  };
}

export interface WhatsAppInboundMessageLike {
  key: {
    remoteJid?: string;
    participant?: string;
    id?: string;
    fromMe?: boolean;
  };
  message?: {
    conversation?: string;
    extendedTextMessage?: {
      text?: string;
    };
    imageMessage?: {
      caption?: string;
      mimetype?: string;
    };
    videoMessage?: {
      caption?: string;
      mimetype?: string;
    };
    audioMessage?: {
      mimetype?: string;
      ptt?: boolean;
    };
    documentMessage?: {
      caption?: string;
      fileName?: string;
      mimetype?: string;
    };
    reactionMessage?: {
      text?: string;
    };
  };
  messageTimestamp?: number | string;
  pushName?: string;
}

export interface WhatsAppMessagesUpsertLike {
  type?: "notify" | "append";
  messages: WhatsAppInboundMessageLike[];
}

export interface WhatsAppSocketLike {
  ev: {
    on(
      event: "connection.update",
      listener: (update: WhatsAppConnectionUpdateLike) => void
    ): void;
    on(
      event: "messages.upsert",
      listener: (event: WhatsAppMessagesUpsertLike) => void
    ): void;
  };
  sendMessage(jid: string, payload: Record<string, unknown>): Promise<unknown>;
}

export interface WhatsAppOutboundMessage {
  jid: string;
  payload: Record<string, unknown>;
  type: "text" | WhatsAppMediaType;
}

export interface WhatsAppMediaDownloadRecord {
  jid: string;
  messageId?: string;
  mediaType: WhatsAppMediaType;
  byteLength: number;
}

export type WhatsAppMediaDownloadResult = Uint8Array | ArrayBuffer;

export type WhatsAppMediaDownloader = (
  message: WhatsAppInboundMessageLike,
  mediaType: WhatsAppMediaType
) => Promise<WhatsAppMediaDownloadResult>;

export interface WhatsAppAdapterOptions {
  mediaDownloader?: WhatsAppMediaDownloader;
  autoDownloadMedia?: boolean;
}

export interface WhatsAppSendMediaInput {
  jid: string;
  mediaType: WhatsAppMediaType;
  media: Uint8Array | { url: string };
  caption?: string;
  mimeType?: string;
  fileName?: string;
  asVoiceNote?: boolean;
}

interface ResolvedInboundMessage {
  text: string;
  messageType: "text" | "reaction" | WhatsAppMediaType;
  mediaType?: WhatsAppMediaType;
  mediaLabel?: string;
}

function ensureConnected(connected: boolean): void {
  if (!connected) {
    throw new Error("WhatsApp adapter is not connected");
  }
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }

  return value;
}

function toByteLength(input: WhatsAppMediaDownloadResult): number {
  return input instanceof ArrayBuffer ? input.byteLength : input.byteLength;
}

function getMediaType(
  message: WhatsAppInboundMessageLike["message"]
): WhatsAppMediaType | undefined {
  if (!message) {
    return undefined;
  }

  if (message.imageMessage) {
    return "image";
  }

  if (message.videoMessage) {
    return "video";
  }

  if (message.audioMessage) {
    return "audio";
  }

  if (message.documentMessage) {
    return "document";
  }

  return undefined;
}

function resolveInboundMessage(message: WhatsAppInboundMessageLike["message"]): ResolvedInboundMessage | null {
  if (!message) {
    return null;
  }

  if (typeof message.conversation === "string" && message.conversation.trim().length > 0) {
    return {
      text: message.conversation.trim(),
      messageType: "text"
    };
  }

  const extended = message.extendedTextMessage?.text;
  if (typeof extended === "string" && extended.trim().length > 0) {
    return {
      text: extended.trim(),
      messageType: "text"
    };
  }

  const mediaType = getMediaType(message);
  if (mediaType) {
    if (mediaType === "image") {
      const caption = message.imageMessage?.caption?.trim();
      return {
        text: caption && caption.length > 0 ? caption : "[image]",
        messageType: "image",
        mediaType: "image",
        mediaLabel: "imageMessage"
      };
    }

    if (mediaType === "video") {
      const caption = message.videoMessage?.caption?.trim();
      return {
        text: caption && caption.length > 0 ? caption : "[video]",
        messageType: "video",
        mediaType: "video",
        mediaLabel: "videoMessage"
      };
    }

    if (mediaType === "audio") {
      const isVoiceNote = message.audioMessage?.ptt === true;
      return {
        text: isVoiceNote ? "[voice note]" : "[audio]",
        messageType: "audio",
        mediaType: "audio",
        mediaLabel: "audioMessage"
      };
    }

    const caption = message.documentMessage?.caption?.trim();
    const fileName = message.documentMessage?.fileName?.trim();
    return {
      text: caption && caption.length > 0 ? caption : fileName && fileName.length > 0 ? `[document: ${fileName}]` : "[document]",
      messageType: "document",
      mediaType: "document",
      mediaLabel: "documentMessage"
    };
  }

  const reactionText = message.reactionMessage?.text?.trim();
  if (reactionText && reactionText.length > 0) {
    return {
      text: `reaction:${reactionText}`,
      messageType: "reaction"
    };
  }

  return null;
}

function toEnvelope(message: WhatsAppInboundMessageLike): ChannelMessageEnvelope | null {
  const remoteJid = message.key.remoteJid;
  if (typeof remoteJid !== "string" || remoteJid.trim().length === 0) {
    return null;
  }

  const resolved = resolveInboundMessage(message.message);
  if (!resolved) {
    return null;
  }

  const participant = message.key.participant;
  const userId =
    typeof participant === "string" && participant.trim().length > 0
      ? participant
      : remoteJid;

  const timestamp =
    typeof message.messageTimestamp === "number" || typeof message.messageTimestamp === "string"
      ? Number(message.messageTimestamp)
      : undefined;

  return normalizeEnvelope({
    channel: "whatsapp",
    userId,
    content: resolved.text,
    sessionId: remoteJid,
    metadata: {
      remoteJid,
      messageId: message.key.id,
      fromMe: message.key.fromMe === true,
      messageType: resolved.messageType,
      ...(resolved.mediaLabel ? { mediaLabel: resolved.mediaLabel } : {}),
      ...(typeof timestamp === "number" && Number.isFinite(timestamp) ? { timestamp } : {}),
      ...(message.pushName ? { pushName: message.pushName } : {})
    }
  });
}

function toMediaPayload(input: WhatsAppSendMediaInput): Record<string, unknown> {
  if (input.mediaType === "image") {
    return {
      image: input.media,
      ...(input.caption ? { caption: input.caption } : {})
    };
  }

  if (input.mediaType === "video") {
    return {
      video: input.media,
      ...(input.caption ? { caption: input.caption } : {})
    };
  }

  if (input.mediaType === "audio") {
    return {
      audio: input.media,
      ...(input.mimeType ? { mimetype: input.mimeType } : {}),
      ...(input.asVoiceNote ? { ptt: true } : {})
    };
  }

  return {
    document: input.media,
    ...(input.caption ? { caption: input.caption } : {}),
    ...(input.fileName ? { fileName: input.fileName } : {}),
    ...(input.mimeType ? { mimetype: input.mimeType } : {})
  };
}

export function normalizeWhatsAppEnvelope(message: WhatsAppInboundMessageLike): ChannelMessageEnvelope | null {
  return toEnvelope(message);
}

export class WhatsAppAdapter extends BaseChannelAdapter {
  readonly name = "whatsapp";
  private connected = false;
  private connectionState: WhatsAppConnectionState = "disconnected";
  private socket: WhatsAppSocketLike | null = null;
  private readonly outbound: WhatsAppOutboundMessage[] = [];
  private readonly inbound: ChannelMessageEnvelope[] = [];
  private readonly mediaDownloads: WhatsAppMediaDownloadRecord[] = [];
  private readonly mediaDownloader: WhatsAppMediaDownloader | undefined;
  private readonly autoDownloadMedia: boolean;

  constructor(options: WhatsAppAdapterOptions = {}) {
    super();
    this.mediaDownloader = options.mediaDownloader;
    this.autoDownloadMedia = options.autoDownloadMedia !== false;
  }

  async connect(): Promise<void> {
    this.connected = true;
    this.connectionState = "connected";
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.connectionState = "disconnected";
    this.socket = null;
  }

  bindSocket(socket: WhatsAppSocketLike): void {
    this.socket = socket;
    this.connectionState = "connecting";

    socket.ev.on("connection.update", (update) => {
      this.handleConnectionUpdate(update);
    });

    socket.ev.on("messages.upsert", (event) => {
      void this.receiveBaileysUpsert(event);
    });
  }

  getConnectionState(): WhatsAppConnectionState {
    return this.connectionState;
  }

  async sendMessage(envelope: ChannelMessageEnvelope): Promise<void> {
    ensureConnected(this.connected);

    const normalized = normalizeEnvelope(envelope);
    const metadata = normalized.metadata ?? {};
    const metadataJid = typeof metadata.remoteJid === "string" ? metadata.remoteJid : undefined;
    const jid = metadataJid ?? normalized.sessionId ?? normalized.userId;
    const safeJid = assertNonEmptyString(jid, "jid");
    const payload = {
      text: normalized.content
    };

    this.outbound.push({
      jid: safeJid,
      payload,
      type: "text"
    });

    if (this.socket) {
      await this.socket.sendMessage(safeJid, payload);
    }
  }

  async receiveWhatsAppText(userId: string, content: string, sessionId?: string): Promise<void> {
    ensureConnected(this.connected);

    await this.emitMessage({
      channel: "whatsapp",
      userId,
      content,
      ...(sessionId ? { sessionId } : {})
    });
  }

  async receiveBaileysUpsert(event: WhatsAppMessagesUpsertLike): Promise<ChannelMessageEnvelope[]> {
    ensureConnected(this.connected);

    const messages = Array.isArray(event.messages) ? event.messages : [];
    const envelopes: ChannelMessageEnvelope[] = [];

    for (const message of messages) {
      const envelope = toEnvelope(message);
      if (!envelope) {
        continue;
      }

      this.inbound.push(envelope);
      envelopes.push(envelope);
      await this.emitMessage(envelope);
      await this.maybeDownloadMedia(message);
    }

    return envelopes;
  }

  async sendMedia(input: WhatsAppSendMediaInput): Promise<void> {
    ensureConnected(this.connected);

    const jid = assertNonEmptyString(input.jid, "jid");
    const payload = toMediaPayload(input);

    this.outbound.push({
      jid,
      payload,
      type: input.mediaType
    });

    if (this.socket) {
      await this.socket.sendMessage(jid, payload);
    }
  }

  getOutboundMessages(): WhatsAppOutboundMessage[] {
    return [...this.outbound];
  }

  getInboundMessages(): ChannelMessageEnvelope[] {
    return [...this.inbound];
  }

  getMediaDownloads(): WhatsAppMediaDownloadRecord[] {
    return [...this.mediaDownloads];
  }

  private handleConnectionUpdate(update: WhatsAppConnectionUpdateLike): void {
    if (typeof update.qr === "string" && update.qr.length > 0) {
      this.connectionState = "qr";
      return;
    }

    if (update.connection === "open") {
      this.connectionState = "connected";
      return;
    }

    if (update.connection === "connecting") {
      this.connectionState = "connecting";
      return;
    }

    if (update.connection === "close") {
      this.connectionState = "disconnected";
    }
  }

  private async maybeDownloadMedia(message: WhatsAppInboundMessageLike): Promise<void> {
    if (!this.autoDownloadMedia || !this.mediaDownloader) {
      return;
    }

    const mediaType = getMediaType(message.message);
    if (!mediaType) {
      return;
    }

    const remoteJid = message.key.remoteJid;
    if (typeof remoteJid !== "string" || remoteJid.trim().length === 0) {
      return;
    }

    const media = await this.mediaDownloader(message, mediaType);
    this.mediaDownloads.push({
      jid: remoteJid,
      mediaType,
      byteLength: toByteLength(media),
      ...(message.key.id ? { messageId: message.key.id } : {})
    });
  }
}
