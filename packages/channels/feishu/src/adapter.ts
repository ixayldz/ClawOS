import { BaseChannelAdapter, normalizeEnvelope } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";

export interface FeishuOutboundMessage {
  chatId: string;
  text: string;
  replyToMessageId?: string;
  metadata?: Record<string, unknown>;
}

export interface FeishuApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

export interface FeishuEventEnvelopeLike {
  header?: {
    event_type?: string;
    event_id?: string;
    tenant_key?: string;
  };
  event?: {
    sender?: {
      sender_id?: {
        open_id?: string;
        union_id?: string;
        user_id?: string;
      };
    };
    message?: {
      message_id?: string;
      chat_id?: string;
      message_type?: string;
      content?: string;
    };
  };
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function parseTextContent(rawContent: string | undefined): string | null {
  if (!rawContent || rawContent.trim().length === 0) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawContent) as { text?: unknown };
    if (typeof parsed.text === "string" && parsed.text.trim().length > 0) {
      return parsed.text.trim();
    }
  } catch {
    const normalized = rawContent.trim();
    if (normalized.length > 0) {
      return normalized;
    }
  }

  return null;
}

function parseApprovalCommand(text: string): FeishuApprovalDecision | null {
  const normalized = text.trim();
  const slashMatch = normalized.match(/^\/(approve|reject)\s+([a-z0-9._:-]+)$/i);
  if (slashMatch) {
    const action = slashMatch[1]?.toLowerCase();
    const approvalId = slashMatch[2];
    if (!action || !approvalId) {
      return null;
    }
    return {
      approvalId,
      decision: action === "approve" ? "approved" : "rejected"
    };
  }

  const colonMatch = normalized.match(/^approval:(approved|rejected):([a-z0-9._:-]+)$/i);
  if (!colonMatch) {
    return null;
  }

  const decision = colonMatch[1]?.toLowerCase();
  const approvalId = colonMatch[2];
  if (!decision || !approvalId) {
    return null;
  }
  return {
    approvalId,
    decision: decision === "approved" ? "approved" : "rejected"
  };
}

export class FeishuAdapter extends BaseChannelAdapter {
  readonly name = "feishu";
  private connected = false;
  private readonly outbound: FeishuOutboundMessage[] = [];

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Feishu adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const chatId = assertNonEmptyString(
      metadata.chatId ?? envelope.sessionId ?? envelope.userId,
      "metadata.chatId"
    );
    const replyToMessageId =
      typeof metadata.replyToMessageId === "string" && metadata.replyToMessageId.trim().length > 0
        ? metadata.replyToMessageId.trim()
        : undefined;

    this.outbound.push({
      chatId,
      text: envelope.content,
      ...(replyToMessageId ? { replyToMessageId } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    });
  }

  async receiveEvent(input: FeishuEventEnvelopeLike): Promise<ChannelMessageEnvelope | null> {
    if (!this.connected) {
      throw new Error("Feishu adapter is not connected");
    }

    if (input.header?.event_type !== "im.message.receive_v1") {
      return null;
    }
    const message = input.event?.message;
    if (!message || message.message_type !== "text") {
      return null;
    }

    const content = parseTextContent(message.content);
    const chatId = message.chat_id?.trim();
    const senderId =
      input.event?.sender?.sender_id?.open_id?.trim() ??
      input.event?.sender?.sender_id?.union_id?.trim() ??
      input.event?.sender?.sender_id?.user_id?.trim();
    if (!content || !chatId || !senderId) {
      return null;
    }

    const envelope = normalizeEnvelope({
      channel: "feishu",
      userId: senderId,
      content,
      sessionId: chatId,
      metadata: {
        ...(message.message_id ? { messageId: message.message_id } : {}),
        ...(input.header?.event_id ? { eventId: input.header.event_id } : {}),
        ...(input.header?.tenant_key ? { tenantKey: input.header.tenant_key } : {})
      }
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  parseApprovalCommand(text: string): FeishuApprovalDecision | null {
    return parseApprovalCommand(text);
  }

  sendStreamChunk(input: { chatId: string; traceId: string; chunk: string; done?: boolean }): void {
    if (!this.connected) {
      throw new Error("Feishu adapter is not connected");
    }

    const chatId = assertNonEmptyString(input.chatId, "chatId");
    const traceId = assertNonEmptyString(input.traceId, "traceId");

    this.outbound.push({
      chatId,
      text: input.chunk,
      metadata: {
        traceId,
        stream: true,
        done: input.done === true
      }
    });
  }

  getOutboundMessages(): FeishuOutboundMessage[] {
    return [...this.outbound];
  }
}
