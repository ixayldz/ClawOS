import { BaseChannelAdapter } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";
import { normalizeEnvelope } from "@clawos/channel-shared";
import { InlineKeyboard } from "grammy";

export interface TelegramOutboundMessage {
  chatId: number | string;
  text: string;
  messageThreadId?: number;
  replyMarkup?: InlineKeyboard;
  metadata?: Record<string, unknown>;
}

export interface TelegramApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

export interface TelegramUpdateLike {
  message?: {
    message_id?: number;
    text?: string;
    date?: number;
    from?: {
      id?: number | string;
      username?: string;
    };
    chat?: {
      id?: number | string;
      type?: string;
      title?: string;
      username?: string;
    };
    message_thread_id?: number;
  };
  callback_query?: {
    id?: string;
    data?: string;
    from?: {
      id?: number | string;
      username?: string;
    };
    message?: {
      message_id?: number;
      chat?: {
        id?: number | string;
      };
      message_thread_id?: number;
    };
  };
}

export interface TelegramBotApiLike {
  sendMessage(
    chatId: number | string,
    text: string,
    options?: {
      message_thread_id?: number;
      reply_markup?: InlineKeyboard;
    }
  ): Promise<unknown>;
}

function parseApprovalAction(action: string): TelegramApprovalDecision | null {
  const [prefix, decision, approvalId] = action.split(":");
  if (prefix !== "approval") {
    return null;
  }
  if (decision !== "approved" && decision !== "rejected") {
    return null;
  }
  if (!approvalId || approvalId.trim().length === 0) {
    return null;
  }

  return {
    approvalId,
    decision
  };
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }

  return value;
}

function toStringId(value: number | string | undefined): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }

  return null;
}

export class TelegramAdapter extends BaseChannelAdapter {
  readonly name = "telegram";
  private connected = false;
  private readonly outbound: TelegramOutboundMessage[] = [];
  private botApi: TelegramBotApiLike | null = null;

  bindApi(botApi: TelegramBotApiLike): void {
    this.botApi = botApi;
  }

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Telegram adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const chatId =
      (typeof metadata.chatId === "number" || typeof metadata.chatId === "string"
        ? metadata.chatId
        : null) ??
      envelope.sessionId ??
      envelope.userId;
    const messageThreadId =
      typeof metadata.messageThreadId === "number" ? metadata.messageThreadId : undefined;
    const replyMarkup =
      metadata.replyMarkup instanceof InlineKeyboard ? metadata.replyMarkup : undefined;

    const outbound: TelegramOutboundMessage = {
      chatId,
      text: envelope.content,
      ...(messageThreadId !== undefined ? { messageThreadId } : {}),
      ...(replyMarkup ? { replyMarkup } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    };
    this.outbound.push(outbound);

    if (this.botApi) {
      await this.botApi.sendMessage(chatId, envelope.content, {
        ...(messageThreadId !== undefined ? { message_thread_id: messageThreadId } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {})
      });
    }
  }

  async receiveTelegramText(userId: string, content: string, chatId?: string): Promise<void> {
    if (!this.connected) {
      throw new Error("Telegram adapter is not connected");
    }

    await this.emitMessage({
      channel: "telegram",
      userId,
      content,
      ...(chatId ? { sessionId: chatId } : {})
    });
  }

  async receiveUpdate(raw: TelegramUpdateLike): Promise<ChannelMessageEnvelope | null> {
    if (!this.connected) {
      throw new Error("Telegram adapter is not connected");
    }

    const message = raw.message;
    if (!message) {
      return null;
    }

    const text = message.text?.trim();
    if (!text) {
      return null;
    }

    const fromId = toStringId(message.from?.id);
    const chatId = toStringId(message.chat?.id);
    if (!fromId || !chatId) {
      return null;
    }

    const envelope = normalizeEnvelope({
      channel: "telegram",
      userId: fromId,
      content: text,
      sessionId: chatId,
      metadata: {
        chatId,
        ...(message.message_id !== undefined ? { messageId: message.message_id } : {}),
        ...(message.date !== undefined ? { date: message.date } : {}),
        ...(message.message_thread_id !== undefined
          ? { messageThreadId: message.message_thread_id }
          : {})
      }
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  sendStreamChunk(input: {
    chatId: number | string;
    traceId: string;
    chunk: string;
    done?: boolean;
    messageThreadId?: number;
  }): void {
    if (!this.connected) {
      throw new Error("Telegram adapter is not connected");
    }

    this.outbound.push({
      chatId: input.chatId,
      text: input.chunk,
      ...(input.messageThreadId !== undefined
        ? { messageThreadId: input.messageThreadId }
        : {}),
      metadata: {
        traceId: assertNonEmptyString(input.traceId, "traceId"),
        stream: true,
        done: input.done === true
      }
    });
  }

  buildApprovalKeyboard(input: {
    approvalId: string;
    traceId?: string;
  }): InlineKeyboard {
    const approvalId = assertNonEmptyString(input.approvalId, "approvalId");

    const keyboard = new InlineKeyboard()
      .text("Approve", `approval:approved:${approvalId}`)
      .text("Reject", `approval:rejected:${approvalId}`);

    if (input.traceId) {
      keyboard.row().text(`Trace: ${input.traceId}`, `approval:trace:${approvalId}`);
    }

    return keyboard;
  }

  parseApprovalCallback(update: TelegramUpdateLike): TelegramApprovalDecision | null {
    const callbackData = update.callback_query?.data;
    if (!callbackData || typeof callbackData !== "string") {
      return null;
    }

    return parseApprovalAction(callbackData);
  }

  getOutboundMessages(): TelegramOutboundMessage[] {
    return [...this.outbound];
  }
}
