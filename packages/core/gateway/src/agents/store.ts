import type { AgentRecord, AgentStatus } from "@clawos/shared-types";
import postgres, { type Sql } from "postgres";

import { createTraceId } from "../utils/trace.js";

export interface AgentListQuery {
  limit?: number;
  cursor?: string;
}

export interface AgentListResult {
  agents: AgentRecord[];
  nextCursor?: string;
}

export interface CreateAgentInput {
  name: string;
  model: string;
  status?: AgentStatus;
  config?: Record<string, unknown>;
}

export interface UpdateAgentInput {
  name?: string;
  model?: string;
  status?: AgentStatus;
  config?: Record<string, unknown>;
}

export interface AgentStore {
  list(workspaceId: string, query?: AgentListQuery): Promise<AgentListResult>;
  create(workspaceId: string, input: CreateAgentInput): Promise<AgentRecord>;
  get(workspaceId: string, agentId: string): Promise<AgentRecord | null>;
  update(workspaceId: string, agentId: string, input: UpdateAgentInput): Promise<AgentRecord | null>;
  delete(workspaceId: string, agentId: string): Promise<boolean>;
}

function parseJsonRecord(raw: string | null): Record<string, unknown> | undefined {
  if (!raw) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

type AgentRow = {
  id: string;
  workspace_id: string;
  name: string;
  model: string;
  status: AgentStatus;
  config: string | null;
  created_at_ms: string | number;
  updated_at_ms: string | number;
};

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function toAgentRecord(row: AgentRow): AgentRecord {
  const config = parseJsonRecord(row.config);
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    model: row.model,
    status: row.status,
    ...(config ? { config } : {}),
    createdAtMs: toMs(row.created_at_ms),
    updatedAtMs: toMs(row.updated_at_ms)
  };
}

export class InMemoryAgentStore implements AgentStore {
  private readonly agentsByWorkspace = new Map<string, Map<string, AgentRecord>>();
  private lastCreatedAtMs = 0;

  async list(workspaceId: string, query: AgentListQuery = {}): Promise<AgentListResult> {
    const workspaceAgents = this.getWorkspaceAgents(workspaceId, false);
    if (!workspaceAgents) {
      return {
        agents: []
      };
    }

    const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 50;
    const ordered = [...workspaceAgents.values()].sort((a, b) => b.createdAtMs - a.createdAtMs);

    const startIndex = query.cursor
      ? Math.max(
          0,
          ordered.findIndex((record) => record.id === query.cursor) + 1
        )
      : 0;

    const page = ordered.slice(startIndex, startIndex + limit);
    const next = ordered[startIndex + limit];
    const nextCursor = next && page.length > 0 ? (page[page.length - 1] as AgentRecord).id : undefined;

    return {
      agents: page,
      ...(nextCursor ? { nextCursor } : {})
    };
  }

  async create(workspaceId: string, input: CreateAgentInput): Promise<AgentRecord> {
    const nowCandidate = Date.now();
    const now = nowCandidate > this.lastCreatedAtMs ? nowCandidate : this.lastCreatedAtMs + 1;
    this.lastCreatedAtMs = now;
    const workspaceAgents = this.getWorkspaceAgents(workspaceId, true);
    const record: AgentRecord = {
      id: createTraceId(),
      workspaceId,
      name: input.name,
      model: input.model,
      status: input.status ?? "active",
      ...(input.config ? { config: input.config } : {}),
      createdAtMs: now,
      updatedAtMs: now
    };

    workspaceAgents.set(record.id, record);
    return record;
  }

  async get(workspaceId: string, agentId: string): Promise<AgentRecord | null> {
    const workspaceAgents = this.getWorkspaceAgents(workspaceId, false);
    if (!workspaceAgents) {
      return null;
    }

    return workspaceAgents.get(agentId) ?? null;
  }

  async update(
    workspaceId: string,
    agentId: string,
    input: UpdateAgentInput
  ): Promise<AgentRecord | null> {
    const workspaceAgents = this.getWorkspaceAgents(workspaceId, false);
    if (!workspaceAgents) {
      return null;
    }

    const existing = workspaceAgents.get(agentId);
    if (!existing) {
      return null;
    }

    const nowCandidate = Date.now();
    const now = nowCandidate > existing.updatedAtMs ? nowCandidate : existing.updatedAtMs + 1;
    const updated: AgentRecord = {
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.config !== undefined ? { config: input.config } : {}),
      updatedAtMs: now
    };

    workspaceAgents.set(agentId, updated);
    return updated;
  }

  async delete(workspaceId: string, agentId: string): Promise<boolean> {
    const workspaceAgents = this.getWorkspaceAgents(workspaceId, false);
    if (!workspaceAgents) {
      return false;
    }

    return workspaceAgents.delete(agentId);
  }

  private getWorkspaceAgents(
    workspaceId: string,
    createIfMissing: true
  ): Map<string, AgentRecord>;
  private getWorkspaceAgents(
    workspaceId: string,
    createIfMissing: false
  ): Map<string, AgentRecord> | undefined;
  private getWorkspaceAgents(
    workspaceId: string,
    createIfMissing: boolean
  ): Map<string, AgentRecord> | undefined {
    const existing = this.agentsByWorkspace.get(workspaceId);
    if (existing) {
      return existing;
    }

    if (!createIfMissing) {
      return undefined;
    }

    const created = new Map<string, AgentRecord>();
    this.agentsByWorkspace.set(workspaceId, created);
    return created;
  }
}

export interface PostgresAgentStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresAgentStore implements AgentStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly tableName = "clawos_agents";

  constructor(options: PostgresAgentStoreOptions) {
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
      throw new Error("PostgresAgentStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async list(workspaceId: string, query: AgentListQuery = {}): Promise<AgentListResult> {
    await this.ensureInitialized();
    const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 50;
    const rows = await this.sql<AgentRow[]>`
      select
        id,
        workspace_id,
        name,
        model,
        status,
        config,
        created_at_ms,
        updated_at_ms
      from ${this.sql(this.tableName)}
      where workspace_id = ${workspaceId}
      order by created_at_ms desc, id desc
    `;

    const ordered = rows.map((row) => toAgentRecord(row));
    const startIndex = query.cursor
      ? Math.max(
          0,
          ordered.findIndex((record) => record.id === query.cursor) + 1
        )
      : 0;
    const page = ordered.slice(startIndex, startIndex + limit);
    const next = ordered[startIndex + limit];
    const nextCursor = next && page.length > 0 ? (page[page.length - 1] as AgentRecord).id : undefined;

    return {
      agents: page,
      ...(nextCursor ? { nextCursor } : {})
    };
  }

  async create(workspaceId: string, input: CreateAgentInput): Promise<AgentRecord> {
    await this.ensureInitialized();
    const now = Date.now();
    const id = createTraceId();
    const configJson = input.config ? JSON.stringify(input.config) : null;
    const rows = await this.sql<AgentRow[]>`
      insert into ${this.sql(this.tableName)} (
        id,
        workspace_id,
        name,
        model,
        status,
        config,
        created_at_ms,
        updated_at_ms
      )
      values (
        ${id},
        ${workspaceId},
        ${input.name},
        ${input.model},
        ${input.status ?? "active"},
        ${configJson},
        ${now},
        ${now}
      )
      returning
        id,
        workspace_id,
        name,
        model,
        status,
        config,
        created_at_ms,
        updated_at_ms
    `;

    const created = rows[0];
    if (!created) {
      throw new Error("Failed to create agent");
    }

    return toAgentRecord(created);
  }

  async get(workspaceId: string, agentId: string): Promise<AgentRecord | null> {
    await this.ensureInitialized();
    const rows = await this.sql<AgentRow[]>`
      select
        id,
        workspace_id,
        name,
        model,
        status,
        config,
        created_at_ms,
        updated_at_ms
      from ${this.sql(this.tableName)}
      where workspace_id = ${workspaceId} and id = ${agentId}
      limit 1
    `;
    const row = rows[0];
    return row ? toAgentRecord(row) : null;
  }

  async update(
    workspaceId: string,
    agentId: string,
    input: UpdateAgentInput
  ): Promise<AgentRecord | null> {
    await this.ensureInitialized();
    const existing = await this.get(workspaceId, agentId);
    if (!existing) {
      return null;
    }

    const nowCandidate = Date.now();
    const now = nowCandidate > existing.updatedAtMs ? nowCandidate : existing.updatedAtMs + 1;
    const nextName = input.name ?? existing.name;
    const nextModel = input.model ?? existing.model;
    const nextStatus = input.status ?? existing.status;
    const nextConfig =
      input.config !== undefined
        ? input.config
        : existing.config
          ? existing.config
          : null;
    const nextConfigJson = nextConfig ? JSON.stringify(nextConfig) : null;

    const rows = await this.sql<AgentRow[]>`
      update ${this.sql(this.tableName)}
      set
        name = ${nextName},
        model = ${nextModel},
        status = ${nextStatus},
        config = ${nextConfigJson},
        updated_at_ms = ${now}
      where workspace_id = ${workspaceId} and id = ${agentId}
      returning
        id,
        workspace_id,
        name,
        model,
        status,
        config,
        created_at_ms,
        updated_at_ms
    `;
    const row = rows[0];
    return row ? toAgentRecord(row) : null;
  }

  async delete(workspaceId: string, agentId: string): Promise<boolean> {
    await this.ensureInitialized();
    const result = await this.sql`
      delete from ${this.sql(this.tableName)}
      where workspace_id = ${workspaceId} and id = ${agentId}
    `;
    return Number(result.count ?? 0) > 0;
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
        workspace_id text not null,
        name text not null,
        model text not null,
        status text not null,
        config text,
        created_at_ms bigint not null,
        updated_at_ms bigint not null
      )
    `;
    await this.sql`
      create index if not exists clawos_agents_workspace_created_idx
      on ${this.sql(this.tableName)} (workspace_id, created_at_ms desc)
    `;
    await this.sql`
      create index if not exists clawos_agents_workspace_status_idx
      on ${this.sql(this.tableName)} (workspace_id, status)
    `;
  }
}
