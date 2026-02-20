import type { Channel } from "@clawos/shared-types";
import postgres, { type Sql } from "postgres";

import type {
  MemoryEntry,
  MemoryRole,
  MemoryStore,
  SessionIdentifier,
  SessionListFilter,
  SessionMemorySnapshot
} from "../types.js";

const TABLE_NAME = "clawos_memory_events";

type MemoryEventRow = {
  event_id: string | number;
  entry_id: string | null;
  event_type: string;
  role: string | null;
  content: string;
  created_at_ms: string | number;
};

type SessionRow = {
  workspace_id: string;
  user_id: string;
  session_id: string;
  channel: Channel;
};

function isMemoryRole(value: string | null): value is MemoryRole {
  return value === "user" || value === "assistant" || value === "system";
}

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface PostgresMemoryStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresMemoryStore implements MemoryStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;

  constructor(options: PostgresMemoryStoreOptions) {
    if (options.sql) {
      this.sql = options.sql;
      this.ownsClient = false;
    } else if (options.connectionString) {
      this.sql = postgres(options.connectionString, {
        max: options.maxConnections ?? 2,
        onnotice: () => {}
      });
      this.ownsClient = true;
    } else {
      throw new Error("PostgresMemoryStore requires either sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async appendEntry(entry: MemoryEntry): Promise<void> {
    await this.ensureInitialized();
    await this.sql`
      insert into clawos_memory_events (
        workspace_id,
        user_id,
        session_id,
        channel,
        event_type,
        entry_id,
        role,
        content,
        created_at_ms
      )
      values (
        ${entry.workspaceId},
        ${entry.userId},
        ${entry.sessionId},
        ${entry.channel},
        'entry',
        ${entry.id},
        ${entry.role},
        ${entry.content},
        ${entry.createdAtMs}
      )
    `;
  }

  async appendSummary(
    id: SessionIdentifier,
    summary: string,
    updatedAtMs: number
  ): Promise<void> {
    await this.ensureInitialized();
    await this.sql`
      insert into clawos_memory_events (
        workspace_id,
        user_id,
        session_id,
        channel,
        event_type,
        entry_id,
        role,
        content,
        created_at_ms
      )
      values (
        ${id.workspaceId},
        ${id.userId},
        ${id.sessionId},
        ${id.channel},
        'summary',
        null,
        null,
        ${summary},
        ${updatedAtMs}
      )
    `;
  }

  async readSession(id: SessionIdentifier): Promise<SessionMemorySnapshot | null> {
    await this.ensureInitialized();
    const rows = await this.sql<MemoryEventRow[]>`
      select
        event_id,
        entry_id,
        event_type,
        role,
        content,
        created_at_ms
      from clawos_memory_events
      where
        workspace_id = ${id.workspaceId}
        and user_id = ${id.userId}
        and session_id = ${id.sessionId}
        and channel = ${id.channel}
      order by created_at_ms asc, event_id asc
    `;

    if (rows.length === 0) {
      return null;
    }

    const entries: MemoryEntry[] = [];
    let summary: string | null = null;
    let updatedAtMs = 0;

    for (const row of rows) {
      const createdAtMs = toMs(row.created_at_ms);
      updatedAtMs = Math.max(updatedAtMs, createdAtMs);

      if (row.event_type === "summary") {
        summary = row.content;
        continue;
      }

      if (row.event_type !== "entry" || !isMemoryRole(row.role)) {
        continue;
      }

      entries.push({
        id: row.entry_id ?? `mem_pg_${row.event_id}`,
        workspaceId: id.workspaceId,
        userId: id.userId,
        sessionId: id.sessionId,
        channel: id.channel,
        role: row.role,
        content: row.content,
        createdAtMs
      });
    }

    if (entries.length === 0 && !summary) {
      return null;
    }

    return {
      ...id,
      summary,
      entries,
      updatedAtMs
    };
  }

  async listSessionsByUser(filter: SessionListFilter): Promise<SessionIdentifier[]> {
    await this.ensureInitialized();
    let rows: SessionRow[];

    if (filter.channel && filter.sessionId) {
      rows = await this.sql<SessionRow[]>`
        select workspace_id, user_id, session_id, channel
        from ${this.sql(TABLE_NAME)}
        where
          workspace_id = ${filter.workspaceId}
          and user_id = ${filter.userId}
          and channel = ${filter.channel}
          and session_id = ${filter.sessionId}
        group by workspace_id, user_id, session_id, channel
        order by session_id asc
      `;
    } else if (filter.channel) {
      rows = await this.sql<SessionRow[]>`
        select workspace_id, user_id, session_id, channel
        from ${this.sql(TABLE_NAME)}
        where
          workspace_id = ${filter.workspaceId}
          and user_id = ${filter.userId}
          and channel = ${filter.channel}
        group by workspace_id, user_id, session_id, channel
        order by session_id asc
      `;
    } else if (filter.sessionId) {
      rows = await this.sql<SessionRow[]>`
        select workspace_id, user_id, session_id, channel
        from ${this.sql(TABLE_NAME)}
        where
          workspace_id = ${filter.workspaceId}
          and user_id = ${filter.userId}
          and session_id = ${filter.sessionId}
        group by workspace_id, user_id, session_id, channel
        order by session_id asc
      `;
    } else {
      rows = await this.sql<SessionRow[]>`
        select workspace_id, user_id, session_id, channel
        from ${this.sql(TABLE_NAME)}
        where
          workspace_id = ${filter.workspaceId}
          and user_id = ${filter.userId}
        group by workspace_id, user_id, session_id, channel
        order by session_id asc
      `;
    }

    return rows.map((row) => ({
      workspaceId: row.workspace_id,
      userId: row.user_id,
      sessionId: row.session_id,
      channel: row.channel
    }));
  }

  async deleteSession(id: SessionIdentifier): Promise<boolean> {
    await this.ensureInitialized();
    const result = await this.sql`
      delete from ${this.sql(TABLE_NAME)}
      where
        workspace_id = ${id.workspaceId}
        and user_id = ${id.userId}
        and session_id = ${id.sessionId}
        and channel = ${id.channel}
    `;

    return Number(result.count ?? 0) > 0;
  }

  async deleteUserMemory(workspaceId: string, userId: string, channel?: Channel): Promise<number> {
    await this.ensureInitialized();

    if (channel) {
      const result = await this.sql`
        delete from ${this.sql(TABLE_NAME)}
        where
          workspace_id = ${workspaceId}
          and user_id = ${userId}
          and channel = ${channel}
      `;
      return Number(result.count ?? 0);
    }

    const result = await this.sql`
      delete from ${this.sql(TABLE_NAME)}
      where
        workspace_id = ${workspaceId}
        and user_id = ${userId}
    `;
    return Number(result.count ?? 0);
  }

  async close(): Promise<void> {
    if (!this.ownsClient) {
      return;
    }

    await this.sql.end({ timeout: 5 });
  }

  private async ensureInitialized(): Promise<void> {
    await this.initializePromise;
  }

  private async initialize(): Promise<void> {
    await this.sql`
      create table if not exists ${this.sql(TABLE_NAME)} (
        event_id bigserial primary key,
        workspace_id text not null,
        user_id text not null,
        session_id text not null,
        channel text not null,
        event_type text not null,
        entry_id text,
        role text,
        content text not null,
        created_at_ms bigint not null
      )
    `;

    await this.sql`
      create index if not exists clawos_memory_events_session_idx
      on ${this.sql(TABLE_NAME)} (
        workspace_id,
        user_id,
        session_id,
        channel,
        created_at_ms,
        event_id
      )
    `;

    await this.sql`
      create index if not exists clawos_memory_events_user_idx
      on ${this.sql(TABLE_NAME)} (
        workspace_id,
        user_id,
        channel,
        session_id
      )
    `;
  }
}
