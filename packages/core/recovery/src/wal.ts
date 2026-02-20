import type { WalEntry } from "./types.js";
import postgres, { type Sql } from "postgres";

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function parseUnknown(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

type WalRow = {
  id: string;
  trace_id: string;
  operation: string;
  payload: string;
  status: "pending" | "committed" | "rolled_back";
  created_at_ms: string | number;
  updated_at_ms: string | number;
  error: string | null;
};

function toWalEntry(row: WalRow): WalEntry {
  return {
    id: row.id,
    traceId: row.trace_id,
    operation: row.operation,
    payload: parseUnknown(row.payload),
    status: row.status,
    createdAtMs: toMs(row.created_at_ms),
    updatedAtMs: toMs(row.updated_at_ms),
    ...(row.error ? { error: row.error } : {})
  };
}

export interface WalStore {
  begin(traceId: string, operation: string, payload: unknown): Promise<WalEntry>;
  commit(id: string): Promise<WalEntry | null>;
  rollback(id: string, error?: string): Promise<WalEntry | null>;
  listPending(): Promise<WalEntry[]>;
  getById(id: string): Promise<WalEntry | null>;
}

export class InMemoryWal implements WalStore {
  private readonly entries = new Map<string, WalEntry>();

  async begin(traceId: string, operation: string, payload: unknown): Promise<WalEntry> {
    const now = Date.now();
    const entry: WalEntry = {
      id: createId("wal"),
      traceId,
      operation,
      payload,
      status: "pending",
      createdAtMs: now,
      updatedAtMs: now
    };

    this.entries.set(entry.id, entry);
    return entry;
  }

  async commit(id: string): Promise<WalEntry | null> {
    const entry = this.entries.get(id);
    if (!entry) {
      return null;
    }

    entry.status = "committed";
    entry.updatedAtMs = Date.now();
    this.entries.set(id, entry);
    return entry;
  }

  async rollback(id: string, error?: string): Promise<WalEntry | null> {
    const entry = this.entries.get(id);
    if (!entry) {
      return null;
    }

    entry.status = "rolled_back";
    entry.updatedAtMs = Date.now();
    if (error) {
      entry.error = error;
    }
    this.entries.set(id, entry);
    return entry;
  }

  async listPending(): Promise<WalEntry[]> {
    return [...this.entries.values()].filter((entry) => entry.status === "pending");
  }

  async getById(id: string): Promise<WalEntry | null> {
    return this.entries.get(id) ?? null;
  }
}

export interface PostgresWalStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresWalStore implements WalStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly tableName = "clawos_recovery_wal";

  constructor(options: PostgresWalStoreOptions) {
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
      throw new Error("PostgresWalStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async begin(traceId: string, operation: string, payload: unknown): Promise<WalEntry> {
    await this.ensureInitialized();
    const now = Date.now();
    const rows = await this.sql<WalRow[]>`
      insert into ${this.sql(this.tableName)} (
        id,
        trace_id,
        operation,
        payload,
        status,
        created_at_ms,
        updated_at_ms,
        error
      )
      values (
        ${createId("wal")},
        ${traceId},
        ${operation},
        ${JSON.stringify(payload ?? {})},
        ${"pending"},
        ${now},
        ${now},
        ${null}
      )
      returning
        id,
        trace_id,
        operation,
        payload,
        status,
        created_at_ms,
        updated_at_ms,
        error
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("Failed to create WAL entry");
    }

    return toWalEntry(row);
  }

  async commit(id: string): Promise<WalEntry | null> {
    await this.ensureInitialized();
    const now = Date.now();
    const rows = await this.sql<WalRow[]>`
      update ${this.sql(this.tableName)}
      set
        status = ${"committed"},
        updated_at_ms = ${now}
      where id = ${id}
      returning
        id,
        trace_id,
        operation,
        payload,
        status,
        created_at_ms,
        updated_at_ms,
        error
    `;
    const row = rows[0];
    return row ? toWalEntry(row) : null;
  }

  async rollback(id: string, error?: string): Promise<WalEntry | null> {
    await this.ensureInitialized();
    const now = Date.now();
    const rows = await this.sql<WalRow[]>`
      update ${this.sql(this.tableName)}
      set
        status = ${"rolled_back"},
        updated_at_ms = ${now},
        error = ${error ?? null}
      where id = ${id}
      returning
        id,
        trace_id,
        operation,
        payload,
        status,
        created_at_ms,
        updated_at_ms,
        error
    `;
    const row = rows[0];
    return row ? toWalEntry(row) : null;
  }

  async listPending(): Promise<WalEntry[]> {
    await this.ensureInitialized();
    const rows = await this.sql<WalRow[]>`
      select
        id,
        trace_id,
        operation,
        payload,
        status,
        created_at_ms,
        updated_at_ms,
        error
      from ${this.sql(this.tableName)}
      where status = ${"pending"}
      order by created_at_ms asc
    `;
    return rows.map((row) => toWalEntry(row));
  }

  async getById(id: string): Promise<WalEntry | null> {
    await this.ensureInitialized();
    const rows = await this.sql<WalRow[]>`
      select
        id,
        trace_id,
        operation,
        payload,
        status,
        created_at_ms,
        updated_at_ms,
        error
      from ${this.sql(this.tableName)}
      where id = ${id}
      limit 1
    `;
    const row = rows[0];
    return row ? toWalEntry(row) : null;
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
        payload text not null,
        status text not null,
        created_at_ms bigint not null,
        updated_at_ms bigint not null,
        error text
      )
    `;
    await this.sql`
      create index if not exists clawos_recovery_wal_status_created_idx
      on ${this.sql(this.tableName)} (status, created_at_ms)
    `;
    await this.sql`
      create index if not exists clawos_recovery_wal_trace_idx
      on ${this.sql(this.tableName)} (trace_id, created_at_ms)
    `;
  }
}
