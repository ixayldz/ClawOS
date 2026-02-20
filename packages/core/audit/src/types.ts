import type { Channel } from "@clawos/shared-types";

export type AuditStatus = "success" | "denied" | "error" | "timeout" | "pending";

export interface AuditRecord {
  id: string;
  traceId: string;
  workspaceId?: string;
  action: string;
  status: AuditStatus;
  createdAtMs: number;
  redactionApplied: boolean;
  retentionExpiresAtMs?: number;
  userId?: string;
  channel?: Channel;
  tool?: string;
  toolCalls?: number;
  modelTokens?: number;
  input?: unknown;
  output?: unknown;
  details?: string[];
  latencyMs?: number;
  cost?: number;
}

export interface AuditRecordInput
  extends Omit<AuditRecord, "id" | "createdAtMs" | "redactionApplied" | "retentionExpiresAtMs"> {
  createdAtMs?: number;
  redactionApplied?: boolean;
}

export interface AuditFilter {
  workspaceId?: string;
  traceId?: string;
  action?: string;
  status?: AuditStatus;
  fromMs?: number;
  toMs?: number;
  limit?: number;
  redactionApplied?: boolean;
}
