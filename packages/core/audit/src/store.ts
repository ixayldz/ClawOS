import type { AuditFilter, AuditRecord, AuditRecordInput } from "./types.js";

const DEFAULT_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function createId(): string {
  return `aud_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }

  for (const nested of Object.values(value as Record<string, unknown>)) {
    deepFreeze(nested);
  }

  return Object.freeze(value);
}

export interface InMemoryAuditStoreOptions {
  retentionMs?: number | "unlimited";
  now?: () => number;
}

export class InMemoryAuditStore {
  private records: Readonly<AuditRecord>[] = [];
  private retentionMs: number | "unlimited";
  private readonly now: () => number;

  constructor(options: InMemoryAuditStoreOptions = {}) {
    this.retentionMs = options.retentionMs ?? DEFAULT_RETENTION_DAYS * DAY_MS;
    this.now = options.now ?? Date.now;
  }

  append(input: AuditRecordInput): AuditRecord {
    const createdAtMs = input.createdAtMs ?? this.now();
    const retentionExpiresAtMs =
      this.retentionMs === "unlimited" ? undefined : createdAtMs + this.retentionMs;

    this.pruneExpired(createdAtMs);

    const record: AuditRecord = {
      id: createId(),
      traceId: input.traceId,
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      action: input.action,
      status: input.status,
      createdAtMs,
      redactionApplied: input.redactionApplied ?? true,
      ...(typeof retentionExpiresAtMs === "number" ? { retentionExpiresAtMs } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.channel ? { channel: input.channel } : {}),
      ...(input.tool ? { tool: input.tool } : {}),
      ...(typeof input.toolCalls === "number" ? { toolCalls: input.toolCalls } : {}),
      ...(typeof input.modelTokens === "number" ? { modelTokens: input.modelTokens } : {}),
      ...(input.input !== undefined ? { input: input.input } : {}),
      ...(input.output !== undefined ? { output: input.output } : {}),
      ...(input.details ? { details: input.details } : {}),
      ...(typeof input.latencyMs === "number" ? { latencyMs: input.latencyMs } : {}),
      ...(typeof input.cost === "number" ? { cost: input.cost } : {})
    };

    const frozenRecord = deepFreeze(record);
    this.records.push(frozenRecord);
    return frozenRecord;
  }

  list(filter: AuditFilter = {}): AuditRecord[] {
    this.pruneExpired(this.now());

    const base = this.records
      .filter((record) => {
        if (filter.traceId && record.traceId !== filter.traceId) {
          return false;
        }

        if (filter.workspaceId && record.workspaceId !== filter.workspaceId) {
          return false;
        }

        if (filter.action && record.action !== filter.action) {
          return false;
        }

        if (filter.status && record.status !== filter.status) {
          return false;
        }

        if (
          typeof filter.redactionApplied === "boolean" &&
          record.redactionApplied !== filter.redactionApplied
        ) {
          return false;
        }

        if (typeof filter.fromMs === "number" && record.createdAtMs < filter.fromMs) {
          return false;
        }

        if (typeof filter.toMs === "number" && record.createdAtMs > filter.toMs) {
          return false;
        }

        return true;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    if (!filter.limit || filter.limit <= 0) {
      return base;
    }

    return base.slice(0, filter.limit);
  }

  private pruneExpired(referenceMs: number): void {
    const retentionMs = this.retentionMs;
    if (retentionMs === "unlimited") {
      return;
    }

    const before = this.records.length;
    this.records = this.records.filter((record) => {
      const expiry = record.retentionExpiresAtMs;
      if (typeof expiry === "number") {
        return expiry > referenceMs;
      }

      return record.createdAtMs + retentionMs > referenceMs;
    });

    if (before !== this.records.length) {
      this.records.sort((a, b) => a.createdAtMs - b.createdAtMs);
    }
  }

  setRetentionMs(value: number | "unlimited"): void {
    this.retentionMs = value;
  }

  getRetentionMs(): number | "unlimited" {
    return this.retentionMs;
  }
}
