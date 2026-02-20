import type { ChannelMessageEnvelope } from "./types.js";

export function createEnvelope(input: ChannelMessageEnvelope): ChannelMessageEnvelope {
  return {
    channel: input.channel,
    userId: input.userId,
    content: input.content,
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {})
  };
}
