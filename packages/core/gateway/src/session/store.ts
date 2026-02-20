import type { Channel } from "@clawos/shared-types";

export interface SessionRecord {
  id: string;
  workspaceId: string;
  userId: string;
  channel: Channel;
  status: "active" | "closed";
  createdAtMs: number;
  lastActiveAtMs: number;
}

export interface SessionStore {
  create(input: {
    id: string;
    workspaceId: string;
    userId: string;
    channel: Channel;
  }): Promise<SessionRecord>;
  get(sessionId: string): Promise<SessionRecord | null>;
  touch(sessionId: string): Promise<void>;
  close(sessionId: string): Promise<void>;
}

export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  async create(input: {
    id: string;
    workspaceId: string;
    userId: string;
    channel: Channel;
  }): Promise<SessionRecord> {
    const now = Date.now();
    const session: SessionRecord = {
      id: input.id,
      workspaceId: input.workspaceId,
      userId: input.userId,
      channel: input.channel,
      status: "active",
      createdAtMs: now,
      lastActiveAtMs: now
    };

    this.sessions.set(session.id, session);
    return session;
  }

  async get(sessionId: string): Promise<SessionRecord | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  async touch(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }

    session.lastActiveAtMs = Date.now();
    this.sessions.set(sessionId, session);
  }

  async close(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }

    session.status = "closed";
    session.lastActiveAtMs = Date.now();
    this.sessions.set(sessionId, session);
  }
}
