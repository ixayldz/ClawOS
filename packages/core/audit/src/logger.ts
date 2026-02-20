import { toJsonl } from "./export.js";
import { InMemoryAuditStore } from "./store.js";
import { redactAuditPayload } from "./redaction.js";
import type { AuditFilter, AuditRecord, AuditRecordInput } from "./types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AuditLoggerOptions {
  retentionDays?: number | "unlimited";
  redactionEnabled?: boolean;
  now?: () => number;
  store?: InMemoryAuditStore;
}

export class AuditLogger {
  private readonly store: InMemoryAuditStore;
  private readonly redactionEnabled: boolean;

  constructor(options: AuditLoggerOptions = {}) {
    const retentionMs =
      options.retentionDays === "unlimited"
        ? "unlimited"
        : Math.max(1, options.retentionDays ?? 30) * DAY_MS;

    this.store =
      options.store ??
      new InMemoryAuditStore({
        retentionMs,
        ...(options.now ? { now: options.now } : {})
      });
    this.redactionEnabled = options.redactionEnabled ?? true;
  }

  log(input: AuditRecordInput): AuditRecord {
    const normalized: AuditRecordInput = {
      traceId: input.traceId,
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      action: input.action,
      status: input.status,
      redactionApplied: this.redactionEnabled || input.redactionApplied === true,
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.channel ? { channel: input.channel } : {}),
      ...(input.tool ? { tool: input.tool } : {}),
      ...(typeof input.toolCalls === "number" ? { toolCalls: input.toolCalls } : {}),
      ...(typeof input.modelTokens === "number" ? { modelTokens: input.modelTokens } : {}),
      ...(typeof input.latencyMs === "number" ? { latencyMs: input.latencyMs } : {}),
      ...(typeof input.cost === "number" ? { cost: input.cost } : {}),
      ...(input.details ? { details: input.details } : {}),
      ...(input.createdAtMs !== undefined ? { createdAtMs: input.createdAtMs } : {}),
      ...(input.input !== undefined
        ? {
            input: this.redactionEnabled ? redactAuditPayload(input.input) : input.input
          }
        : {}),
      ...(input.output !== undefined
        ? {
            output: this.redactionEnabled ? redactAuditPayload(input.output) : input.output
          }
        : {})
    };

    return this.store.append(normalized);
  }

  list(filter: AuditFilter = {}): AuditRecord[] {
    return this.store.list(filter);
  }

  exportJsonl(filter: AuditFilter = {}): string {
    return toJsonl(this.list(filter));
  }

  setRetentionPolicy(value: number | "unlimited"): void {
    const normalized = value === "unlimited" ? "unlimited" : Math.max(1, Math.floor(value));
    this.store.setRetentionMs(normalized === "unlimited" ? normalized : normalized * DAY_MS);
  }
}
