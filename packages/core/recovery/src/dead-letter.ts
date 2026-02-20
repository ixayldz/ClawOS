import type { DeadLetterRecord } from "./types.js";
import postgres, { type Sql } from "postgres";

function createId(): string {
  return `dlq_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function toNumber(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseUnknown(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

type DeadLetterRow = {
  id: string;
  trace_id: string;
  operation: string;
  reason: string;
  payload: string;
  created_at_ms: string | number;
  replay_count: string | number;
};

function toDeadLetterRecord(row: DeadLetterRow): DeadLetterRecord {
  return {
    id: row.id,
    traceId: row.trace_id,
    operation: row.operation,
    reason: row.reason,
    payload: parseUnknown(row.payload),
    createdAtMs: toMs(row.created_at_ms),
    replayCount: toNumber(row.replay_count)
  };
}

export interface DeadLetterQueue {
  enqueue(
    traceId: string,
    operation: string,
    reason: string,
    payload: unknown
  ): Promise<DeadLetterRecord>;
  list(): Promise<DeadLetterRecord[]>;
  replay(id: string): Promise<DeadLetterRecord | null>;
}

export class InMemoryDeadLetterQueue implements DeadLetterQueue {
  private readonly records = new Map<string, DeadLetterRecord>();

  async enqueue(
    traceId: string,
    operation: string,
    reason: string,
    payload: unknown
  ): Promise<DeadLetterRecord> {
    const record: DeadLetterRecord = {
      id: createId(),
      traceId,
      operation,
      reason,
      payload,
      createdAtMs: Date.now(),
      replayCount: 0
    };

    this.records.set(record.id, record);
    return record;
  }

  async list(): Promise<DeadLetterRecord[]> {
    return [...this.records.values()].sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  async replay(id: string): Promise<DeadLetterRecord | null> {
    const record = this.records.get(id);
    if (!record) {
      return null;
    }

    record.replayCount += 1;
    this.records.set(id, record);
    return record;
  }
}

export interface PostgresDeadLetterQueueOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresDeadLetterQueue implements DeadLetterQueue {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly tableName = "clawos_recovery_dead_letters";

  constructor(options: PostgresDeadLetterQueueOptions) {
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
      throw new Error("PostgresDeadLetterQueue requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async enqueue(
    traceId: string,
    operation: string,
    reason: string,
    payload: unknown
  ): Promise<DeadLetterRecord> {
    await this.ensureInitialized();
    const createdAtMs = Date.now();
    const rows = await this.sql<DeadLetterRow[]>`
      insert into ${this.sql(this.tableName)} (
        id,
        trace_id,
        operation,
        reason,
        payload,
        created_at_ms,
        replay_count
      )
      values (
        ${createId()},
        ${traceId},
        ${operation},
        ${reason},
        ${JSON.stringify(payload ?? {})},
        ${createdAtMs},
        ${0}
      )
      returning
        id,
        trace_id,
        operation,
        reason,
        payload,
        created_at_ms,
        replay_count
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("Failed to enqueue dead-letter");
    }

    return toDeadLetterRecord(row);
  }

  async list(): Promise<DeadLetterRecord[]> {
    await this.ensureInitialized();
    const rows = await this.sql<DeadLetterRow[]>`
      select
        id,
        trace_id,
        operation,
        reason,
        payload,
        created_at_ms,
        replay_count
      from ${this.sql(this.tableName)}
      order by created_at_ms desc
    `;
    return rows.map((row) => toDeadLetterRecord(row));
  }

  async replay(id: string): Promise<DeadLetterRecord | null> {
    await this.ensureInitialized();
    const rows = await this.sql<DeadLetterRow[]>`
      update ${this.sql(this.tableName)}
      set replay_count = replay_count + 1
      where id = ${id}
      returning
        id,
        trace_id,
        operation,
        reason,
        payload,
        created_at_ms,
        replay_count
    `;
    const row = rows[0];
    return row ? toDeadLetterRecord(row) : null;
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
        trace_id text not null,
        operation text not null,
        reason text not null,
        payload text not null,
        created_at_ms bigint not null,
        replay_count integer not null default 0
      )
    `;
    await this.sql`
      create index if not exists clawos_recovery_dead_letters_created_idx
      on ${this.sql(this.tableName)} (created_at_ms)
    `;
  }
}
