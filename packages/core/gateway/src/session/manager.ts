import type { Channel } from "@clawos/shared-types";

import { createTraceId } from "../utils/trace.js";
import type { SessionRecord, SessionStore } from "./store.js";

export class SessionManager {
  constructor(private readonly store: SessionStore) {}

  async resolveSession(input: {
    workspaceId: string;
    userId: string;
    channel: Channel;
    sessionId?: string;
  }): Promise<SessionRecord> {
    if (input.sessionId) {
      const existing = await this.store.get(input.sessionId);
      if (
        existing &&
        existing.workspaceId === input.workspaceId &&
        existing.userId === input.userId &&
        existing.status === "active"
      ) {
        await this.store.touch(existing.id);
        return existing;
      }
    }

    return this.store.create({
      id: createTraceId(),
      workspaceId: input.workspaceId,
      userId: input.userId,
      channel: input.channel
    });
  }
}
