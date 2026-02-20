import type { CheckpointRecord } from "./types.js";
import postgres, { type Sql } from "postgres";

function createId(): string {
  return `cp_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function parseState(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }

  return {};
}

type CheckpointRow = {
  id: string;
  created_at_ms: string | number;
  state: string;
};

function toCheckpointRecord(row: CheckpointRow): CheckpointRecord {
  return {
    id: row.id,
    createdAtMs: toMs(row.created_at_ms),
    state: parseState(row.state)
  };
}

export interface CheckpointStore {
  save(state: Record<string, unknown>): Promise<CheckpointRecord>;
  latest(): Promise<CheckpointRecord | null>;
}

export class InMemoryCheckpointStore implements CheckpointStore {
  private readonly checkpoints: CheckpointRecord[] = [];

  async save(state: Record<string, unknown>): Promise<CheckpointRecord> {
    const checkpoint: CheckpointRecord = {
      id: createId(),
      createdAtMs: Date.now(),
      state
    };

    this.checkpoints.push(checkpoint);
    return checkpoint;
  }

  async latest(): Promise<CheckpointRecord | null> {
    if (this.checkpoints.length === 0) {
      return null;
    }

    return this.checkpoints[this.checkpoints.length - 1] ?? null;
  }
}

export interface PostgresCheckpointStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresCheckpointStore implements CheckpointStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly tableName = "clawos_recovery_checkpoints";

  constructor(options: PostgresCheckpointStoreOptions) {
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
      throw new Error("PostgresCheckpointStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async save(state: Record<string, unknown>): Promise<CheckpointRecord> {
    await this.ensureInitialized();
    const createdAtMs = Date.now();
    const rows = await this.sql<CheckpointRow[]>`
      insert into ${this.sql(this.tableName)} (
        id,
        created_at_ms,
        state
      )
      values (
        ${createId()},
        ${createdAtMs},
        ${JSON.stringify(state)}
      )
      returning
        id,
        created_at_ms,
        state
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("Failed to create checkpoint");
    }

    return toCheckpointRecord(row);
  }

  async latest(): Promise<CheckpointRecord | null> {
    await this.ensureInitialized();
    const rows = await this.sql<CheckpointRow[]>`
      select
        id,
        created_at_ms,
        state
      from ${this.sql(this.tableName)}
      order by created_at_ms desc, id desc
      limit 1
    `;
    const row = rows[0];
    return row ? toCheckpointRecord(row) : null;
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
      create table if not exists ${this.sql(this.tableName)} (
        id text primary key,
        created_at_ms bigint not null,
        state text not null
      )
    `;
    await this.sql`
      create index if not exists clawos_recovery_checkpoints_created_idx
      on ${this.sql(this.tableName)} (created_at_ms)
    `;
  }
}
