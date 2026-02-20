import { applySlidingWindow, mergeSummaries, summarizeEntries } from "./overflow.js";
import type {
  MemoryAppendInput,
  MemoryDeleteFilter,
  MemoryListFilter,
  MemoryStore,
  SessionIdentifier,
  SessionMemorySnapshot
} from "./types.js";

export interface MemoryManagerOptions {
  maxEntriesPerSession?: number;
  maxCharsPerSession?: number;
  maxSummaryChars?: number;
}

const DEFAULT_MAX_ENTRIES = 40;
const DEFAULT_MAX_CHARS = 8000;
const DEFAULT_MAX_SUMMARY_CHARS = 2000;

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function resolveMax(
  value: number | undefined,
  fallback: number,
  minimum: number
): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return Math.max(minimum, Math.floor(value));
}

function keyFor(id: SessionIdentifier): string {
  return `${id.workspaceId}::${id.channel}::${id.userId}::${id.sessionId}`;
}

function cloneSnapshot(snapshot: SessionMemorySnapshot): SessionMemorySnapshot {
  return {
    ...snapshot,
    entries: snapshot.entries.map((entry) => ({ ...entry }))
  };
}

export class MemoryManager {
  private readonly cache = new Map<string, SessionMemorySnapshot>();
  private readonly maxEntriesPerSession: number;
  private readonly maxCharsPerSession: number;
  private readonly maxSummaryChars: number;

  constructor(
    private readonly store: MemoryStore,
    options: MemoryManagerOptions = {}
  ) {
    this.maxEntriesPerSession = resolveMax(
      options.maxEntriesPerSession,
      DEFAULT_MAX_ENTRIES,
      1
    );
    this.maxCharsPerSession = resolveMax(options.maxCharsPerSession, DEFAULT_MAX_CHARS, 256);
    this.maxSummaryChars = resolveMax(
      options.maxSummaryChars,
      DEFAULT_MAX_SUMMARY_CHARS,
      256
    );
  }

  async append(input: MemoryAppendInput): Promise<SessionMemorySnapshot> {
    const normalizedContent = input.content.trim();
    if (!normalizedContent) {
      return this.getSession({
        workspaceId: input.workspaceId,
        userId: input.userId,
        sessionId: input.sessionId,
        channel: input.channel
      });
    }

    const session = await this.ensureSession({
      workspaceId: input.workspaceId,
      userId: input.userId,
      sessionId: input.sessionId,
      channel: input.channel
    });

    const createdAtMs = input.createdAtMs ?? Date.now();
    const entry = {
      id: createId("mem"),
      workspaceId: input.workspaceId,
      userId: input.userId,
      sessionId: input.sessionId,
      channel: input.channel,
      role: input.role,
      content: normalizedContent,
      createdAtMs
    } as const;

    session.entries.push(entry);
    session.updatedAtMs = createdAtMs;

    const windowed = applySlidingWindow(
      session.entries,
      this.maxEntriesPerSession,
      this.maxCharsPerSession
    );
    session.entries = windowed.kept;

    if (windowed.removed.length > 0) {
      const summaryChunk = summarizeEntries(windowed.removed, this.maxSummaryChars);
      if (summaryChunk) {
        session.summary = mergeSummaries(
          session.summary,
          summaryChunk,
          this.maxSummaryChars
        );
        await this.store.appendSummary(
          {
            workspaceId: input.workspaceId,
            userId: input.userId,
            sessionId: input.sessionId,
            channel: input.channel
          },
          session.summary,
          createdAtMs
        );
      }
    }

    await this.store.appendEntry(entry);
    this.cache.set(keyFor(session), session);
    return cloneSnapshot(session);
  }

  async getSession(id: SessionIdentifier): Promise<SessionMemorySnapshot> {
    const session = await this.ensureSession(id);
    return cloneSnapshot(session);
  }

  async listByUser(filter: MemoryListFilter): Promise<SessionMemorySnapshot[]> {
    const sessions = await this.store.listSessionsByUser({
      workspaceId: filter.workspaceId,
      userId: filter.userId,
      ...(filter.channel ? { channel: filter.channel } : {}),
      ...(filter.sessionId ? { sessionId: filter.sessionId } : {})
    });

    const snapshots = await Promise.all(
      sessions.map((id) => this.ensureSession(id))
    );

    snapshots.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const limit = filter.limit && filter.limit > 0 ? filter.limit : undefined;
    const selected = limit ? snapshots.slice(0, limit) : snapshots;
    return selected.map(cloneSnapshot);
  }

  async delete(filter: MemoryDeleteFilter): Promise<number> {
    if (filter.sessionId) {
      const channels = filter.channel
        ? [filter.channel]
        : ([
            "webchat",
            "slack",
            "whatsapp",
            "telegram",
            "discord",
            "teams",
            "signal",
            "lark",
            "feishu"
          ] as const);

      let deleted = 0;
      for (const channel of channels) {
        const id = {
          workspaceId: filter.workspaceId,
          userId: filter.userId,
          sessionId: filter.sessionId,
          channel
        };
        this.cache.delete(keyFor(id));
        const removed = await this.store.deleteSession(id);
        if (removed) {
          deleted += 1;
        }
      }

      return deleted;
    }

    for (const key of this.cache.keys()) {
      const [workspaceId, channel, userId] = key.split("::");
      if (workspaceId !== filter.workspaceId) {
        continue;
      }

      if (userId !== filter.userId) {
        continue;
      }

      if (filter.channel && channel !== filter.channel) {
        continue;
      }

      this.cache.delete(key);
    }

    return this.store.deleteUserMemory(filter.workspaceId, filter.userId, filter.channel);
  }

  private async ensureSession(id: SessionIdentifier): Promise<SessionMemorySnapshot> {
    const key = keyFor(id);
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }

    const fromStore = await this.store.readSession(id);
    if (fromStore) {
      this.cache.set(key, fromStore);
      return fromStore;
    }

    const empty: SessionMemorySnapshot = {
      ...id,
      summary: null,
      entries: [],
      updatedAtMs: 0
    };
    this.cache.set(key, empty);
    return empty;
  }
}
