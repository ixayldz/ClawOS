import type { Channel } from "@clawos/shared-types";
import postgres, { type Sql } from "postgres";

import { cosineSimilarity } from "./math.js";
import type {
  SemanticCandidate,
  SemanticMemoryRecord,
  SemanticStore,
  SemanticStoreInsert,
  SemanticStoreSearch
} from "./types.js";

const TABLE = "clawos_semantic_memories";

type SemanticRow = {
  id: string | number;
  workspace_id: string;
  user_id: string;
  channel: Channel | null;
  content: string;
  metadata: Record<string, unknown> | null;
  embedding_json: unknown;
  created_at_ms: string | number;
  updated_at_ms: string | number;
};

type SemanticScoreRow = SemanticRow & {
  score: string | number;
};

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toScore(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toVector(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "number" ? item : Number(item)))
      .filter((item) => Number.isFinite(item));
  }

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return toVector(parsed);
    } catch {
      return [];
    }
  }

  return [];
}

function toRecord(row: SemanticRow): SemanticMemoryRecord {
  return {
    id: String(row.id),
    workspaceId: row.workspace_id,
    userId: row.user_id,
    ...(row.channel ? { channel: row.channel } : {}),
    content: row.content,
    ...(row.metadata ? { metadata: row.metadata } : {}),
    createdAtMs: toMs(row.created_at_ms),
    updatedAtMs: toMs(row.updated_at_ms)
  };
}

export interface PostgresSemanticStoreOptions {
  connectionString?: string;
  sql?: Sql;
  dimensions?: number;
  preferPgVector?: boolean;
  maxConnections?: number;
}

export class PostgresSemanticStore implements SemanticStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly dimensions: number;
  private readonly initializePromise: Promise<void>;
  private vectorEnabled = false;

  constructor(options: PostgresSemanticStoreOptions) {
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
      throw new Error("PostgresSemanticStore requires sql client or connectionString");
    }

    this.dimensions = Math.max(8, Math.floor(options.dimensions ?? 64));
    this.initializePromise = this.initialize(options.preferPgVector !== false);
    void this.initializePromise.catch(() => {});
  }

  async add(input: SemanticStoreInsert): Promise<SemanticMemoryRecord> {
    await this.ensureInitialized();

    const metadataJson = input.metadata ? JSON.stringify(input.metadata) : null;
    const vectorJson = JSON.stringify(input.vector);

    if (this.vectorEnabled) {
      const vectorLiteral = `[${input.vector.join(",")}]`;
      const rows = await this.sql<SemanticRow[]>`
        insert into clawos_semantic_memories (
          workspace_id,
          user_id,
          channel,
          content,
          metadata,
          embedding_json,
          embedding,
          created_at_ms,
          updated_at_ms
        )
        values (
          ${input.workspaceId},
          ${input.userId},
          ${input.channel ?? null},
          ${input.content},
          ${metadataJson}::jsonb,
          ${vectorJson}::jsonb,
          ${vectorLiteral}::vector,
          ${input.createdAtMs},
          ${input.createdAtMs}
        )
        returning
          id,
          workspace_id,
          user_id,
          channel,
          content,
          metadata,
          embedding_json,
          created_at_ms,
          updated_at_ms
      `;

      const row = rows[0];
      if (!row) {
        throw new Error("Failed to insert semantic memory");
      }

      return toRecord(row);
    }

    const rows = await this.sql<SemanticRow[]>`
      insert into clawos_semantic_memories (
        workspace_id,
        user_id,
        channel,
        content,
        metadata,
        embedding_json,
        created_at_ms,
        updated_at_ms
      )
      values (
        ${input.workspaceId},
        ${input.userId},
        ${input.channel ?? null},
        ${input.content},
        ${metadataJson}::jsonb,
        ${vectorJson}::jsonb,
        ${input.createdAtMs},
        ${input.createdAtMs}
      )
      returning
        id,
        workspace_id,
        user_id,
        channel,
        content,
        metadata,
        embedding_json,
        created_at_ms,
        updated_at_ms
    `;

    const row = rows[0];
    if (!row) {
      throw new Error("Failed to insert semantic memory");
    }

    return toRecord(row);
  }

  async search(input: SemanticStoreSearch): Promise<SemanticCandidate[]> {
    await this.ensureInitialized();

    if (this.vectorEnabled) {
      const vectorLiteral = `[${input.vector.join(",")}]`;
      const rows = input.channel
        ? await this.sql<SemanticScoreRow[]>`
            select
              id,
              workspace_id,
              user_id,
              channel,
              content,
              metadata,
              embedding_json,
              created_at_ms,
              updated_at_ms,
              (1 - (embedding <=> ${vectorLiteral}::vector)) as score
            from ${this.sql(TABLE)}
            where
              workspace_id = ${input.workspaceId}
              and user_id = ${input.userId}
              and channel = ${input.channel}
              and embedding is not null
            order by embedding <=> ${vectorLiteral}::vector asc
            limit ${input.topK}
          `
        : await this.sql<SemanticScoreRow[]>`
            select
              id,
              workspace_id,
              user_id,
              channel,
              content,
              metadata,
              embedding_json,
              created_at_ms,
              updated_at_ms,
              (1 - (embedding <=> ${vectorLiteral}::vector)) as score
            from ${this.sql(TABLE)}
            where
              workspace_id = ${input.workspaceId}
              and user_id = ${input.userId}
              and embedding is not null
            order by embedding <=> ${vectorLiteral}::vector asc
            limit ${input.topK}
          `;

      return rows.map((row) => ({
        ...toRecord(row),
        vector: toVector(row.embedding_json),
        score: toScore(row.score)
      }));
    }

    const rows = input.channel
      ? await this.sql<SemanticRow[]>`
          select
            id,
            workspace_id,
            user_id,
            channel,
            content,
            metadata,
            embedding_json,
            created_at_ms,
            updated_at_ms
          from ${this.sql(TABLE)}
          where
            workspace_id = ${input.workspaceId}
            and user_id = ${input.userId}
            and channel = ${input.channel}
          order by updated_at_ms desc
          limit ${Math.max(100, input.topK * 8)}
        `
      : await this.sql<SemanticRow[]>`
          select
            id,
            workspace_id,
            user_id,
            channel,
            content,
            metadata,
            embedding_json,
            created_at_ms,
            updated_at_ms
          from ${this.sql(TABLE)}
          where
            workspace_id = ${input.workspaceId}
            and user_id = ${input.userId}
          order by updated_at_ms desc
          limit ${Math.max(100, input.topK * 8)}
        `;

    return rows
      .map((row) => {
        const vector = toVector(row.embedding_json);
        return {
          ...toRecord(row),
          vector,
          score: cosineSimilarity(vector, input.vector)
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, input.topK);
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

  private async initialize(preferPgVector: boolean): Promise<void> {
    await this.sql`
      create table if not exists ${this.sql(TABLE)} (
        id bigserial primary key,
        workspace_id text not null,
        user_id text not null,
        channel text,
        content text not null,
        metadata jsonb,
        embedding_json jsonb not null,
        created_at_ms bigint not null,
        updated_at_ms bigint not null
      )
    `;

    await this.sql`
      create index if not exists clawos_semantic_memories_workspace_user_idx
      on ${this.sql(TABLE)} (workspace_id, user_id, updated_at_ms)
    `;

    await this.sql`
      create index if not exists clawos_semantic_memories_workspace_user_channel_idx
      on ${this.sql(TABLE)} (workspace_id, user_id, channel, updated_at_ms)
    `;

    if (!preferPgVector) {
      return;
    }

    try {
      await this.sql`create extension if not exists vector`;
      await this.sql.unsafe(
        `alter table ${TABLE} add column if not exists embedding vector(${this.dimensions})`
      );
      this.vectorEnabled = true;
    } catch {
      this.vectorEnabled = false;
    }
  }
}
