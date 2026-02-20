import { BaseChannelAdapter } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";
import { normalizeEnvelope } from "@clawos/channel-shared";

export interface SlackOutboundMessage {
  channel: string;
  text: string;
  threadTs?: string;
  blocks?: Record<string, unknown>[];
  metadata?: Record<string, unknown>;
}

export interface SlackApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

type SlackEventLike = Record<string, unknown>;

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value;
}

function asRecord(value: unknown, fieldName: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${fieldName} must be an object`);
  }
  return value as Record<string, unknown>;
}

function resolveSlackEvent(raw: unknown): SlackEventLike {
  const root = asRecord(raw, "slack event");
  const nested = root.event;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as SlackEventLike;
  }
  return root;
}

function parseActionId(actionId: string): SlackApprovalDecision | null {
  const parts = actionId.split(":");
  if (parts.length !== 3) {
    return null;
  }

  const [prefix, decision, approvalId] = parts;
  if (prefix !== "approval" || (decision !== "approved" && decision !== "rejected")) {
    return null;
  }
  if (typeof approvalId !== "string" || approvalId.trim().length === 0) {
    return null;
  }

  return {
    approvalId,
    decision
  };
}

export class SlackAdapter extends BaseChannelAdapter {
  readonly name = "slack";
  private connected = false;
  private readonly outbound: SlackOutboundMessage[] = [];

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Slack adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const channel = assertNonEmptyString(
      metadata.channelId ?? metadata.channel ?? "general",
      "metadata.channelId"
    );
    const threadTs = typeof metadata.threadTs === "string" ? metadata.threadTs : undefined;

    this.outbound.push({
      channel,
      text: envelope.content,
      ...(threadTs ? { threadTs } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    });
  }

  async receiveSlackText(userId: string, content: string, sessionId?: string): Promise<void> {
    if (!this.connected) {
      throw new Error("Slack adapter is not connected");
    }

    await this.emitMessage({
      channel: "slack",
      userId,
      content,
      ...(sessionId ? { sessionId } : {})
    });
  }

  async receiveSlackEvent(raw: unknown): Promise<ChannelMessageEnvelope> {
    if (!this.connected) {
      throw new Error("Slack adapter is not connected");
    }

    const event = resolveSlackEvent(raw);
    const userId = assertNonEmptyString(event.user, "event.user");
    const content = assertNonEmptyString(event.text, "event.text");
    const sessionId = typeof event.thread_ts === "string" ? event.thread_ts : undefined;
    const channelId = typeof event.channel === "string" ? event.channel : undefined;

    const envelope = normalizeEnvelope({
      channel: "slack",
      userId,
      content,
      ...(sessionId ? { sessionId } : {}),
      ...(channelId
        ? {
            metadata: {
              channelId
            }
          }
        : {})
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  sendStreamChunk(input: {
    channelId: string;
    traceId: string;
    chunk: string;
    done?: boolean;
    threadTs?: string;
  }): void {
    if (!this.connected) {
      throw new Error("Slack adapter is not connected");
    }

    const channel = assertNonEmptyString(input.channelId, "channelId");
    const traceId = assertNonEmptyString(input.traceId, "traceId");

    this.outbound.push({
      channel,
      text: input.chunk,
      ...(input.threadTs ? { threadTs: input.threadTs } : {}),
      metadata: {
        traceId,
        stream: true,
        done: input.done === true
      }
    });
  }

  buildApprovalBlocks(input: {
    approvalId: string;
    reason?: string;
    traceId?: string;
  }): Record<string, unknown>[] {
    const approvalId = assertNonEmptyString(input.approvalId, "approvalId");
    const reason = input.reason?.trim() || "This action requires your approval.";

    return [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Approval required*\\n${reason}`
        }
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            style: "primary",
            text: {
              type: "plain_text",
              text: "Approve"
            },
            action_id: `approval:approved:${approvalId}`,
            ...(input.traceId ? { value: input.traceId } : {})
          },
          {
            type: "button",
            style: "danger",
            text: {
              type: "plain_text",
              text: "Reject"
            },
            action_id: `approval:rejected:${approvalId}`,
            ...(input.traceId ? { value: input.traceId } : {})
          }
        ]
      }
    ];
  }

  parseApprovalAction(raw: unknown): SlackApprovalDecision | null {
    const payload = asRecord(raw, "slack action payload");
    const actions = payload.actions;
    if (!Array.isArray(actions) || actions.length === 0) {
      return null;
    }

    const first = actions[0];
    if (!first || typeof first !== "object" || Array.isArray(first)) {
      return null;
    }

    const actionId = (first as Record<string, unknown>).action_id;
    if (typeof actionId !== "string") {
      return null;
    }

    return parseActionId(actionId);
  }

  getOutboundMessages(): SlackOutboundMessage[] {
    return [...this.outbound];
  }
}
