import type { Channel } from "@clawos/shared-types";

export interface ChannelMessageEnvelope {
  channel: Channel;
  userId: string;
  content: string;
  sessionId?: string;
  metadata?: Record<string, unknown>;
}

export type MessageHandler = (envelope: ChannelMessageEnvelope) => Promise<void> | void;
