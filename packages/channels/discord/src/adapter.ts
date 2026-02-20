import { BaseChannelAdapter } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";
import { normalizeEnvelope } from "@clawos/channel-shared";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type APIButtonComponentWithCustomId
} from "discord.js";

export interface DiscordOutboundMessage {
  channelId: string;
  content: string;
  threadId?: string;
  components?: ActionRowBuilder<ButtonBuilder>[];
  metadata?: Record<string, unknown>;
}

export interface DiscordInboundMessageLike {
  id?: string;
  content?: string;
  channelId?: string;
  author?: {
    id?: string;
    username?: string;
    bot?: boolean;
  };
  threadId?: string;
}

export interface DiscordApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

interface DiscordInteractionLike {
  data?: {
    custom_id?: string;
  };
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }

  return value;
}

function parseApprovalCustomId(customId: string): DiscordApprovalDecision | null {
  const [prefix, decision, approvalId] = customId.split(":");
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

export class DiscordAdapter extends BaseChannelAdapter {
  readonly name = "discord";
  private connected = false;
  private readonly outbound: DiscordOutboundMessage[] = [];

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Discord adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const channelId =
      (typeof metadata.channelId === "string" ? metadata.channelId : undefined) ??
      envelope.sessionId ??
      envelope.userId;
    const threadId = typeof metadata.threadId === "string" ? metadata.threadId : undefined;
    const components = Array.isArray(metadata.components)
      ? (metadata.components as ActionRowBuilder<ButtonBuilder>[])
      : undefined;

    this.outbound.push({
      channelId,
      content: envelope.content,
      ...(threadId ? { threadId } : {}),
      ...(components ? { components } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    });
  }

  async receiveDiscordMessage(raw: DiscordInboundMessageLike): Promise<ChannelMessageEnvelope | null> {
    if (!this.connected) {
      throw new Error("Discord adapter is not connected");
    }

    if (raw.author?.bot === true) {
      return null;
    }

    const userId = raw.author?.id;
    const channelId = raw.channelId;
    const content = raw.content?.trim();

    if (!userId || !channelId || !content) {
      return null;
    }

    const envelope = normalizeEnvelope({
      channel: "discord",
      userId,
      content,
      sessionId: channelId,
      metadata: {
        channelId,
        ...(raw.id ? { messageId: raw.id } : {}),
        ...(raw.threadId ? { threadId: raw.threadId } : {})
      }
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  sendStreamChunk(input: {
    channelId: string;
    traceId: string;
    chunk: string;
    done?: boolean;
    threadId?: string;
  }): void {
    if (!this.connected) {
      throw new Error("Discord adapter is not connected");
    }

    this.outbound.push({
      channelId: assertNonEmptyString(input.channelId, "channelId"),
      content: input.chunk,
      ...(input.threadId ? { threadId: input.threadId } : {}),
      metadata: {
        traceId: assertNonEmptyString(input.traceId, "traceId"),
        stream: true,
        done: input.done === true
      }
    });
  }

  buildApprovalComponents(input: {
    approvalId: string;
  }): ActionRowBuilder<ButtonBuilder>[] {
    const approvalId = assertNonEmptyString(input.approvalId, "approvalId");

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`approval:approved:${approvalId}`)
        .setLabel("Approve")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`approval:rejected:${approvalId}`)
        .setLabel("Reject")
        .setStyle(ButtonStyle.Danger)
    );

    return [row];
  }

  parseApprovalInteraction(raw: DiscordInteractionLike): DiscordApprovalDecision | null {
    const customId = raw.data?.custom_id;
    if (!customId || typeof customId !== "string") {
      return null;
    }

    return parseApprovalCustomId(customId);
  }

  getOutboundMessages(): DiscordOutboundMessage[] {
    return [...this.outbound];
  }

  toComponentPayload(
    components: ActionRowBuilder<ButtonBuilder>[]
  ): APIButtonComponentWithCustomId[][] {
    return components.map((row) => {
      const data = row.toJSON();
      return data.components.filter(
        (item): item is APIButtonComponentWithCustomId =>
          item.type === 2 && "custom_id" in item && typeof item.custom_id === "string"
      );
    });
  }
}
