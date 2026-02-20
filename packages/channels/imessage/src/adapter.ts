import { BaseChannelAdapter, normalizeEnvelope } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";

export interface IosOutboundMessage {
  chatGuid: string;
  text: string;
  metadata?: Record<string, unknown>;
}

export interface BlueBubblesInboundMessage {
  guid?: string;
  text?: string;
  senderId?: string;
  chatGuid?: string;
  timestampMs?: number;
}

export interface IosApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }

  return value.trim();
}

function parseApprovalAction(text: string): IosApprovalDecision | null {
  const normalized = text.trim().toLowerCase();
  const match = normalized.match(/^approval:(approved|rejected):([a-z0-9_-]+)$/i);
  if (!match) {
    return null;
  }

  const decision = match[1]?.toLowerCase();
  if (decision !== "approved" && decision !== "rejected") {
    return null;
  }

  const approvalId = match[2]?.trim();
  if (!approvalId) {
    return null;
  }

  return {
    approvalId,
    decision
  };
}

export class IosMessageAdapter extends BaseChannelAdapter {
  readonly name = "imessage";
  private connected = false;
  private readonly outbound: IosOutboundMessage[] = [];

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("iMessage adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const chatGuid = assertNonEmptyString(
      metadata.chatGuid ?? envelope.sessionId ?? envelope.userId,
      "chatGuid"
    );

    this.outbound.push({
      chatGuid,
      text: envelope.content,
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    });
  }

  async receiveWebhookMessage(input: BlueBubblesInboundMessage): Promise<ChannelMessageEnvelope | null> {
    if (!this.connected) {
      throw new Error("iMessage adapter is not connected");
    }

    const text = input.text?.trim();
    const senderId = input.senderId?.trim();
    const chatGuid = input.chatGuid?.trim();
    if (!text || !senderId || !chatGuid) {
      return null;
    }

    const envelope = normalizeEnvelope({
      channel: "imessage",
      userId: senderId,
      sessionId: chatGuid,
      content: text,
      metadata: {
        ...(input.guid ? { guid: input.guid } : {}),
        ...(typeof input.timestampMs === "number" ? { timestampMs: input.timestampMs } : {})
      }
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  buildApprovalMessage(input: {
    approvalId: string;
    reason?: string;
  }): string {
    const approvalId = assertNonEmptyString(input.approvalId, "approvalId");
    const reason = input.reason?.trim() ?? "This action requires approval.";
    return `${reason}\nReply: approval:approved:${approvalId} or approval:rejected:${approvalId}`;
  }

  parseApprovalMessage(text: string): IosApprovalDecision | null {
    return parseApprovalAction(text);
  }

  sendStreamChunk(input: {
    chatGuid: string;
    traceId: string;
    chunk: string;
    done?: boolean;
  }): void {
    if (!this.connected) {
      throw new Error("iMessage adapter is not connected");
    }

    this.outbound.push({
      chatGuid: assertNonEmptyString(input.chatGuid, "chatGuid"),
      text: input.chunk,
      metadata: {
        traceId: assertNonEmptyString(input.traceId, "traceId"),
        stream: true,
        done: input.done === true
      }
    });
  }

  getOutboundMessages(): IosOutboundMessage[] {
    return [...this.outbound];
  }
}

