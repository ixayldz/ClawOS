import type { ApprovalRecord, ApprovalStatus } from "@clawos/shared-types";
import type { ToolCall } from "@clawos/sandbox";
import postgres, { type Sql } from "postgres";

import { createTraceId } from "../utils/trace.js";

export interface ApprovalRecordInternal extends ApprovalRecord {
  workspaceId: string;
  userId: string;
  sessionId: string;
  requestPayload: unknown;
  toolCall: ToolCall;
}

export interface CreateApprovalInput {
  traceId: string;
  action: string;
  reason: string;
  workspaceId: string;
  userId: string;
  sessionId: string;
  toolCall: ToolCall;
  requestPayload: unknown;
  ttlMinutes: number;
}

export interface ApprovalStore {
  create(input: CreateApprovalInput): Promise<ApprovalRecordInternal>;
  list(workspaceId: string, status?: ApprovalStatus): Promise<ApprovalRecordInternal[]>;
  get(workspaceId: string, approvalId: string): Promise<ApprovalRecordInternal | null>;
  decide(
    workspaceId: string,
    approvalId: string,
    decision: "approved" | "rejected",
    decidedBy: string
  ): Promise<ApprovalRecordInternal | null>;
}

function parseJsonObject(raw: string | null): Record<string, unknown> {
  if (!raw) {
    return {};
  }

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

function toMs(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

type ApprovalRow = {
  id: string;
  trace_id: string;
  user_id: string;
  workspace_id: string;
  action: string;
  reason: string;
  plan: string;
  status: ApprovalStatus;
  decided_by: string | null;
  decided_at_ms: string | number | null;
  expires_at_ms: string | number;
  created_at_ms: string | number;
  session_id: string | null;
  tool_call: string | null;
  request_payload: string | null;
};

function toApprovalInternal(row: ApprovalRow): ApprovalRecordInternal {
  const plan = parseJsonObject(row.plan);
  const parsedToolCall = parseJsonObject(row.tool_call);
  const toolNameFromPlan = typeof plan.tool === "string" ? plan.tool : "unknown.tool";
  const toolInputFromPlan =
    plan.input && typeof plan.input === "object" && !Array.isArray(plan.input)
      ? (plan.input as Record<string, unknown>)
      : {};
  const toolCall: ToolCall = {
    name:
      typeof parsedToolCall.name === "string"
        ? parsedToolCall.name
        : toolNameFromPlan,
    input:
      parsedToolCall.input &&
      typeof parsedToolCall.input === "object" &&
      !Array.isArray(parsedToolCall.input)
        ? (parsedToolCall.input as Record<string, unknown>)
        : toolInputFromPlan
  };

  const decidedAtMs = toMs(row.decided_at_ms);
  return {
    id: row.id,
    traceId: row.trace_id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    sessionId: row.session_id ?? "unknown-session",
    action: row.action,
    reason: row.reason,
    plan,
    status: row.status,
    createdAtMs: toMs(row.created_at_ms) ?? Date.now(),
    expiresAtMs: toMs(row.expires_at_ms) ?? Date.now(),
    ...(row.decided_by ? { decidedBy: row.decided_by } : {}),
    ...(decidedAtMs ? { decidedAtMs } : {}),
    toolCall,
    requestPayload: parseJsonObject(row.request_payload)
  };
}

export class InMemoryApprovalStore implements ApprovalStore {
  private readonly approvals = new Map<string, ApprovalRecordInternal>();

  async create(input: CreateApprovalInput): Promise<ApprovalRecordInternal> {
    const now = Date.now();
    const approval: ApprovalRecordInternal = {
      id: createTraceId(),
      traceId: input.traceId,
      action: input.action,
      workspaceId: input.workspaceId,
      plan: {
        tool: input.toolCall.name,
        input: input.toolCall.input
      },
      reason: input.reason,
      status: "pending",
      createdAtMs: now,
      expiresAtMs: now + input.ttlMinutes * 60_000,
      userId: input.userId,
      sessionId: input.sessionId,
      toolCall: input.toolCall,
      requestPayload: input.requestPayload
    };

    this.approvals.set(approval.id, approval);
    return approval;
  }

  async list(workspaceId: string, status?: ApprovalStatus): Promise<ApprovalRecordInternal[]> {
    this.expireApprovals();
    const records = [...this.approvals.values()].filter((record) => record.workspaceId === workspaceId);
    if (!status) {
      return records.sort((a, b) => b.createdAtMs - a.createdAtMs);
    }

    return records
      .filter((record) => record.status === status)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  async get(workspaceId: string, approvalId: string): Promise<ApprovalRecordInternal | null> {
    this.expireApprovals();
    const approval = this.approvals.get(approvalId);
    if (!approval || approval.workspaceId !== workspaceId) {
      return null;
    }

    return approval;
  }

  async decide(
    workspaceId: string,
    approvalId: string,
    decision: "approved" | "rejected",
    decidedBy: string
  ): Promise<ApprovalRecordInternal | null> {
    this.expireApprovals();
    const approval = this.approvals.get(approvalId);
    if (!approval || approval.workspaceId !== workspaceId) {
      return null;
    }

    if (approval.status !== "pending") {
      return approval;
    }

    approval.status = decision;
    approval.decidedBy = decidedBy;
    approval.decidedAtMs = Date.now();

    this.approvals.set(approvalId, approval);
    return approval;
  }

  private expireApprovals(): void {
    const now = Date.now();
    for (const [id, approval] of this.approvals.entries()) {
      if (approval.status === "pending" && approval.expiresAtMs <= now) {
        approval.status = "expired";
        this.approvals.set(id, approval);
      }
    }
  }
}

export interface PostgresApprovalStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresApprovalStore implements ApprovalStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly tableName = "clawos_approvals";

  constructor(options: PostgresApprovalStoreOptions) {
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
      throw new Error("PostgresApprovalStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async create(input: CreateApprovalInput): Promise<ApprovalRecordInternal> {
    await this.ensureInitialized();
    const now = Date.now();
    const id = createTraceId();
    const plan = JSON.stringify({
      tool: input.toolCall.name,
      input: input.toolCall.input
    });
    const toolCallJson = JSON.stringify(input.toolCall);
    const requestPayloadJson = JSON.stringify(input.requestPayload ?? {});
    const rows = await this.sql<ApprovalRow[]>`
      insert into ${this.sql(this.tableName)} (
        id,
        trace_id,
        user_id,
        workspace_id,
        action,
        reason,
        plan,
        status,
        decided_by,
        decided_at_ms,
        expires_at_ms,
        created_at_ms,
        session_id,
        tool_call,
        request_payload
      )
      values (
        ${id},
        ${input.traceId},
        ${input.userId},
        ${input.workspaceId},
        ${input.action},
        ${input.reason},
        ${plan},
        ${"pending"},
        ${null},
        ${null},
        ${now + input.ttlMinutes * 60_000},
        ${now},
        ${input.sessionId},
        ${toolCallJson},
        ${requestPayloadJson}
      )
      returning
        id,
        trace_id,
        user_id,
        workspace_id,
        action,
        reason,
        plan,
        status,
        decided_by,
        decided_at_ms,
        expires_at_ms,
        created_at_ms,
        session_id,
        tool_call,
        request_payload
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("Failed to create approval");
    }

    return toApprovalInternal(row);
  }

  async list(workspaceId: string, status?: ApprovalStatus): Promise<ApprovalRecordInternal[]> {
    await this.ensureInitialized();
    await this.expireApprovals();
    const rows = status
      ? await this.sql<ApprovalRow[]>`
          select
            id,
            trace_id,
            user_id,
            workspace_id,
            action,
            reason,
            plan,
            status,
            decided_by,
            decided_at_ms,
            expires_at_ms,
            created_at_ms,
            session_id,
            tool_call,
            request_payload
          from ${this.sql(this.tableName)}
          where workspace_id = ${workspaceId} and status = ${status}
          order by created_at_ms desc
        `
      : await this.sql<ApprovalRow[]>`
          select
            id,
            trace_id,
            user_id,
            workspace_id,
            action,
            reason,
            plan,
            status,
            decided_by,
            decided_at_ms,
            expires_at_ms,
            created_at_ms,
            session_id,
            tool_call,
            request_payload
          from ${this.sql(this.tableName)}
          where workspace_id = ${workspaceId}
          order by created_at_ms desc
        `;

    return rows.map((row) => toApprovalInternal(row));
  }

  async get(workspaceId: string, approvalId: string): Promise<ApprovalRecordInternal | null> {
    await this.ensureInitialized();
    await this.expireApprovals();
    const rows = await this.sql<ApprovalRow[]>`
      select
        id,
        trace_id,
        user_id,
        workspace_id,
        action,
        reason,
        plan,
        status,
        decided_by,
        decided_at_ms,
        expires_at_ms,
        created_at_ms,
        session_id,
        tool_call,
        request_payload
      from ${this.sql(this.tableName)}
      where workspace_id = ${workspaceId} and id = ${approvalId}
      limit 1
    `;
    const row = rows[0];
    return row ? toApprovalInternal(row) : null;
  }

  async decide(
    workspaceId: string,
    approvalId: string,
    decision: "approved" | "rejected",
    decidedBy: string
  ): Promise<ApprovalRecordInternal | null> {
    await this.ensureInitialized();
    await this.expireApprovals();
    const existing = await this.get(workspaceId, approvalId);
    if (!existing) {
      return null;
    }
    if (existing.status !== "pending") {
      return existing;
    }

    const decidedAtMs = Date.now();
    const rows = await this.sql<ApprovalRow[]>`
      update ${this.sql(this.tableName)}
      set
        status = ${decision},
        decided_by = ${decidedBy},
        decided_at_ms = ${decidedAtMs}
      where workspace_id = ${workspaceId} and id = ${approvalId}
      returning
        id,
        trace_id,
        user_id,
        workspace_id,
        action,
        reason,
        plan,
        status,
        decided_by,
        decided_at_ms,
        expires_at_ms,
        created_at_ms,
        session_id,
        tool_call,
        request_payload
    `;
    const row = rows[0];
    return row ? toApprovalInternal(row) : null;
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
        user_id text not null,
        workspace_id text not null,
        action text not null,
        reason text not null,
        plan text not null,
        status text not null,
        decided_by text,
        decided_at_ms bigint,
        expires_at_ms bigint not null,
        created_at_ms bigint not null,
        session_id text,
        tool_call text,
        request_payload text
      )
    `;
    await this.sql`
      create index if not exists clawos_approvals_workspace_status_created_idx
      on ${this.sql(this.tableName)} (workspace_id, status, created_at_ms desc)
    `;
    await this.sql`
      create index if not exists clawos_approvals_workspace_created_idx
      on ${this.sql(this.tableName)} (workspace_id, created_at_ms desc)
    `;
  }

  private async expireApprovals(): Promise<void> {
    const now = Date.now();
    await this.sql`
      update ${this.sql(this.tableName)}
      set status = ${"expired"}
      where status = ${"pending"} and expires_at_ms <= ${now}
    `;
  }
}
