import { BaseChannelAdapter, normalizeEnvelope } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";

export interface TeamsOutboundMessage {
  conversationId: string;
  text: string;
  replyToId?: string;
  metadata?: Record<string, unknown>;
}

export interface TeamsApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

export interface TeamsActivityLike {
  type?: string;
  id?: string;
  text?: string;
  from?: {
    id?: string;
    name?: string;
  };
  conversation?: {
    id?: string;
    tenantId?: string;
  };
  replyToId?: string;
  value?: unknown;
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function parseActionId(actionId: string): TeamsApprovalDecision | null {
  const [prefix, decision, approvalId] = actionId.split(":");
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

export class TeamsAdapter extends BaseChannelAdapter {
  readonly name = "teams";
  private connected = false;
  private readonly outbound: TeamsOutboundMessage[] = [];

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Teams adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const conversationId = assertNonEmptyString(
      metadata.conversationId ?? envelope.sessionId ?? envelope.userId,
      "metadata.conversationId"
    );
    const replyToId =
      typeof metadata.replyToId === "string" && metadata.replyToId.trim().length > 0
        ? metadata.replyToId
        : undefined;

    this.outbound.push({
      conversationId,
      text: envelope.content,
      ...(replyToId ? { replyToId } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    });
  }

  async receiveActivity(activity: TeamsActivityLike): Promise<ChannelMessageEnvelope | null> {
    if (!this.connected) {
      throw new Error("Teams adapter is not connected");
    }
    if (activity.type !== "message") {
      return null;
    }

    const text = activity.text?.trim();
    if (!text) {
      return null;
    }
    const userId = activity.from?.id?.trim();
    const conversationId = activity.conversation?.id?.trim();
    if (!userId || !conversationId) {
      return null;
    }

    const envelope = normalizeEnvelope({
      channel: "teams",
      userId,
      content: text,
      sessionId: conversationId,
      metadata: {
        ...(activity.id ? { activityId: activity.id } : {}),
        ...(activity.replyToId ? { replyToId: activity.replyToId } : {}),
        ...(activity.conversation?.tenantId ? { tenantId: activity.conversation.tenantId } : {})
      }
    });
    await this.emitMessage(envelope);
    return envelope;
  }

  sendStreamChunk(input: {
    conversationId: string;
    traceId: string;
    chunk: string;
    done?: boolean;
    replyToId?: string;
  }): void {
    if (!this.connected) {
      throw new Error("Teams adapter is not connected");
    }

    const conversationId = assertNonEmptyString(input.conversationId, "conversationId");
    const traceId = assertNonEmptyString(input.traceId, "traceId");

    this.outbound.push({
      conversationId,
      text: input.chunk,
      ...(input.replyToId ? { replyToId: input.replyToId } : {}),
      metadata: {
        traceId,
        stream: true,
        done: input.done === true
      }
    });
  }

  buildApprovalCard(input: {
    approvalId: string;
    reason?: string;
    traceId?: string;
  }): Record<string, unknown> {
    const approvalId = assertNonEmptyString(input.approvalId, "approvalId");
    const reason = input.reason?.trim() || "This action requires approval.";

    return {
      type: "AdaptiveCard",
      version: "1.5",
      body: [
        {
          type: "TextBlock",
          text: "Approval required",
          weight: "Bolder",
          size: "Medium"
        },
        {
          type: "TextBlock",
          text: reason,
          wrap: true
        },
        ...(input.traceId
          ? [
              {
                type: "TextBlock",
                text: `Trace: ${input.traceId}`,
                isSubtle: true,
                wrap: true
              }
            ]
          : [])
      ],
      actions: [
        {
          type: "Action.Submit",
          title: "Approve",
          data: {
            approvalAction: "approved",
            approvalId
          }
        },
        {
          type: "Action.Submit",
          title: "Reject",
          data: {
            approvalAction: "rejected",
            approvalId
          }
        }
      ]
    };
  }

  parseApprovalAction(activity: TeamsActivityLike): TeamsApprovalDecision | null {
    const value = toRecord(activity.value);
    if (!value) {
      return null;
    }

    if (typeof value.actionId === "string") {
      return parseActionId(value.actionId);
    }

    const approvalId = typeof value.approvalId === "string" ? value.approvalId.trim() : "";
    const approvalAction =
      typeof value.approvalAction === "string" ? value.approvalAction.trim() : "";
    if (!approvalId || (approvalAction !== "approved" && approvalAction !== "rejected")) {
      return null;
    }

    return {
      approvalId,
      decision: approvalAction
    };
  }

  getOutboundMessages(): TeamsOutboundMessage[] {
    return [...this.outbound];
  }
}
