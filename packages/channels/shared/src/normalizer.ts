import type { ChannelMessageEnvelope } from "./types.js";

export function normalizeEnvelope(raw: ChannelMessageEnvelope): ChannelMessageEnvelope {
  return {
    channel: raw.channel,
    userId: raw.userId,
    content: raw.content.trim(),
    ...(raw.sessionId ? { sessionId: raw.sessionId } : {}),
    ...(raw.metadata ? { metadata: raw.metadata } : {})
  };
}
