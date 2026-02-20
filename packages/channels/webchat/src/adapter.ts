import { BaseChannelAdapter } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";
import { normalizeEnvelope } from "@clawos/channel-shared";

export interface WebchatStreamFrame {
  event: "message" | "stream";
  payload: Record<string, unknown>;
}

export interface WebchatRawInboundMessage {
  userId: string;
  content: string;
  sessionId?: string;
  metadata?: Record<string, unknown>;
}

function assertObject(value: unknown, fieldName: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${fieldName} must be an object`);
  }
}

function toRecord(value: unknown, fieldName: string): Record<string, unknown> {
  assertObject(value, fieldName);
  return value;
}

function parseInbound(raw: unknown): WebchatRawInboundMessage {
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  const record = toRecord(parsed, "raw webchat payload");
  const userId = record.userId;
  const content = record.content;
  const sessionId = record.sessionId;
  const metadata = record.metadata;

  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new Error("userId must be a non-empty string");
  }

  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("content must be a non-empty string");
  }

  if (sessionId !== undefined && typeof sessionId !== "string") {
    throw new Error("sessionId must be a string");
  }

  if (metadata !== undefined) {
    assertObject(metadata, "metadata");
  }

  return {
    userId,
    content,
    ...(typeof sessionId === "string" ? { sessionId } : {}),
    ...(metadata ? { metadata } : {})
  };
}

export class WebchatAdapter extends BaseChannelAdapter {
  readonly name = "webchat";
  private connected = false;
  private readonly outbound: ChannelMessageEnvelope[] = [];
  private readonly streamOutbound: WebchatStreamFrame[] = [];

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Webchat adapter is not connected");
    }

    const normalized = normalizeEnvelope(envelope);
    this.outbound.push(normalized);
    this.streamOutbound.push({
      event: "message",
      payload: this.toWsPayload(normalized)
    });
  }

  async receiveMessage(envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Webchat adapter is not connected");
    }

    await this.emitMessage(normalizeEnvelope(envelope));
  }

  async receiveRawMessage(raw: unknown): Promise<ChannelMessageEnvelope> {
    if (!this.connected) {
      throw new Error("Webchat adapter is not connected");
    }

    const inbound = parseInbound(raw);
    const envelope = normalizeEnvelope({
      channel: "webchat",
      userId: inbound.userId,
      content: inbound.content,
      ...(inbound.sessionId ? { sessionId: inbound.sessionId } : {}),
      ...(inbound.metadata ? { metadata: inbound.metadata } : {})
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  sendStreamChunk(input: {
    traceId: string;
    sessionId?: string;
    chunk: string;
    done?: boolean;
  }): void {
    if (!this.connected) {
      throw new Error("Webchat adapter is not connected");
    }

    if (!input.traceId || input.traceId.trim().length === 0) {
      throw new Error("traceId must be a non-empty string");
    }

    this.streamOutbound.push({
      event: "stream",
      payload: {
        traceId: input.traceId,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        chunk: input.chunk,
        done: input.done === true
      }
    });
  }

  getSentMessages(): ChannelMessageEnvelope[] {
    return [...this.outbound];
  }

  getStreamFrames(): WebchatStreamFrame[] {
    return [...this.streamOutbound];
  }

  toSseFrame(frame: WebchatStreamFrame): string {
    return `event: ${frame.event}\ndata: ${JSON.stringify(frame.payload)}\n\n`;
  }

  private toWsPayload(envelope: ChannelMessageEnvelope): Record<string, unknown> {
    return {
      channel: envelope.channel,
      userId: envelope.userId,
      content: envelope.content,
      ...(envelope.sessionId ? { sessionId: envelope.sessionId } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    };
  }
}
