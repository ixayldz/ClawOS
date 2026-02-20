import { BaseChannelAdapter, normalizeEnvelope } from "@clawos/channel-shared";
import type { ChannelMessageEnvelope } from "@clawos/channel-shared";

export interface SignalOutboundMessage {
  recipient: string;
  text: string;
  groupId?: string;
  metadata?: Record<string, unknown>;
}

export interface SignalApprovalDecision {
  approvalId: string;
  decision: "approved" | "rejected";
}

export interface SignalInboundEnvelopeLike {
  envelope?: {
    sourceNumber?: string;
    sourceName?: string;
    timestamp?: number;
    dataMessage?: {
      message?: string;
      groupInfo?: {
        groupId?: string;
      };
    };
  };
}

export interface SignalCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type SignalCommandRunner = (input: {
  command: string;
  args: string[];
}) => Promise<SignalCommandResult>;

export interface SignalAdapterOptions {
  senderNumber: string;
  cliBinary?: string;
  commandRunner?: SignalCommandRunner;
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

const defaultCommandRunner: SignalCommandRunner = async () => ({
  exitCode: 0,
  stdout: "",
  stderr: ""
});

function parseApprovalCommand(text: string): SignalApprovalDecision | null {
  const normalized = text.trim();
  const slashMatch = normalized.match(/^\/(approve|reject)\s+([a-z0-9._:-]+)$/i);
  if (slashMatch) {
    const action = slashMatch[1]?.toLowerCase();
    const approvalId = slashMatch[2];
    if (!approvalId) {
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

export class SignalAdapter extends BaseChannelAdapter {
  readonly name = "signal";
  private connected = false;
  private readonly senderNumber: string;
  private readonly cliBinary: string;
  private readonly commandRunner: SignalCommandRunner;
  private readonly outbound: SignalOutboundMessage[] = [];

  constructor(options: SignalAdapterOptions) {
    super();
    this.senderNumber = assertNonEmptyString(options.senderNumber, "senderNumber");
    this.cliBinary = options.cliBinary?.trim() || "signal-cli";
    this.commandRunner = options.commandRunner ?? defaultCommandRunner;
  }

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async sendMessage(_envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.connected) {
      throw new Error("Signal adapter is not connected");
    }

    const envelope = normalizeEnvelope(_envelope);
    const metadata = envelope.metadata ?? {};
    const recipient = assertNonEmptyString(
      metadata.recipient ?? envelope.sessionId ?? envelope.userId,
      "metadata.recipient"
    );
    const groupId =
      typeof metadata.groupId === "string" && metadata.groupId.trim().length > 0
        ? metadata.groupId.trim()
        : undefined;

    const args = ["-u", this.senderNumber, "send", "-m", envelope.content];
    if (groupId) {
      args.push("-g", groupId);
    } else {
      args.push(recipient);
    }

    const commandResult = await this.commandRunner({
      command: this.cliBinary,
      args
    });
    if (commandResult.exitCode !== 0) {
      throw new Error(commandResult.stderr || "signal-cli send failed");
    }

    this.outbound.push({
      recipient,
      text: envelope.content,
      ...(groupId ? { groupId } : {}),
      ...(envelope.metadata ? { metadata: envelope.metadata } : {})
    });
  }

  async receiveEnvelope(raw: SignalInboundEnvelopeLike): Promise<ChannelMessageEnvelope | null> {
    if (!this.connected) {
      throw new Error("Signal adapter is not connected");
    }

    const envelope = raw.envelope;
    if (!envelope) {
      return null;
    }

    const sourceNumber = envelope.sourceNumber?.trim();
    const message = envelope.dataMessage?.message?.trim();
    if (!sourceNumber || !message) {
      return null;
    }

    const groupId = envelope.dataMessage?.groupInfo?.groupId?.trim();
    const sessionId = groupId || sourceNumber;

    const normalized = normalizeEnvelope({
      channel: "signal",
      userId: sourceNumber,
      content: message,
      sessionId,
      metadata: {
        ...(groupId ? { groupId } : {}),
        ...(envelope.sourceName ? { sourceName: envelope.sourceName } : {}),
        ...(typeof envelope.timestamp === "number" ? { timestamp: envelope.timestamp } : {})
      }
    });
    await this.emitMessage(normalized);
    return normalized;
  }

  parseApprovalCommand(text: string): SignalApprovalDecision | null {
    return parseApprovalCommand(text);
  }

  sendStreamChunk(input: {
    recipient: string;
    traceId: string;
    chunk: string;
    done?: boolean;
    groupId?: string;
  }): void {
    if (!this.connected) {
      throw new Error("Signal adapter is not connected");
    }

    const recipient = assertNonEmptyString(input.recipient, "recipient");
    const traceId = assertNonEmptyString(input.traceId, "traceId");

    this.outbound.push({
      recipient,
      text: input.chunk,
      ...(input.groupId ? { groupId: input.groupId } : {}),
      metadata: {
        traceId,
        stream: true,
        done: input.done === true
      }
    });
  }

  getOutboundMessages(): SignalOutboundMessage[] {
    return [...this.outbound];
  }
}
