import type { AuditLogger } from "@clawos/audit";
import type { AuditRecord } from "@clawos/audit";
import type { BudgetAction, CostSummaryResponse } from "@clawos/shared-types";

export interface CostManagerOptions {
  budgetLimitUsd: number;
  warnPercent: number;
  degradePercent: number;
  stopPercent: number;
  windowDays?: number;
  now?: () => number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toDayKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function normalizePercent(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value <= 0 || value > 1000) {
    return fallback;
  }

  return value;
}

function toBudgetAction(
  usagePercent: number,
  warnPercent: number,
  degradePercent: number,
  stopPercent: number
): BudgetAction {
  if (usagePercent >= stopPercent) {
    return "stop";
  }
  if (usagePercent >= degradePercent) {
    return "degrade";
  }
  if (usagePercent >= warnPercent) {
    return "notify";
  }
  return "ok";
}

export class CostManager {
  private readonly budgetLimitUsd: number;
  private readonly warnPercent: number;
  private readonly degradePercent: number;
  private readonly stopPercent: number;
  private readonly windowDays: number;
  private readonly now: () => number;

  constructor(
    private readonly auditLogger: AuditLogger,
    options: CostManagerOptions
  ) {
    this.budgetLimitUsd = Math.max(0.01, options.budgetLimitUsd);
    this.warnPercent = normalizePercent(options.warnPercent, 80);
    this.degradePercent = normalizePercent(options.degradePercent, 95);
    this.stopPercent = normalizePercent(options.stopPercent, 100);
    this.windowDays = Math.max(1, Math.floor(options.windowDays ?? 30));
    this.now = options.now ?? Date.now;
  }

  summarize(): CostSummaryResponse {
    const nowMs = this.now();
    const fromMs = nowMs - this.windowDays * DAY_MS;
    const records = this.auditLogger.list({
      fromMs,
      limit: 10_000
    });

    const filtered = records.filter((record) => record.status !== "pending");
    const totals = this.calculateTotals(filtered);
    const usagePercent = (totals.totalCostUsd / this.budgetLimitUsd) * 100;
    const budgetAction = toBudgetAction(
      usagePercent,
      this.warnPercent,
      this.degradePercent,
      this.stopPercent
    );

    return {
      currency: "USD",
      budgetLimitUsd: this.budgetLimitUsd,
      totalCostUsd: totals.totalCostUsd,
      totalTokens: totals.totalTokens,
      requestCount: totals.requestCount,
      budgetUsagePercent: Number(usagePercent.toFixed(2)),
      budgetAction,
      generatedAtMs: nowMs,
      timeline: totals.timeline
    };
  }

  getBudgetAction(): BudgetAction {
    return this.summarize().budgetAction;
  }

  getBudgetUsagePercent(): number {
    return this.summarize().budgetUsagePercent;
  }

  private calculateTotals(records: AuditRecord[]): {
    totalCostUsd: number;
    totalTokens: number;
    requestCount: number;
    timeline: CostSummaryResponse["timeline"];
  } {
    let totalCostUsd = 0;
    let totalTokens = 0;
    let requestCount = 0;
    const timelineMap = new Map<
      string,
      { requestCount: number; totalTokens: number; totalCost: number }
    >();

    for (const record of records) {
      requestCount += 1;
      const cost = typeof record.cost === "number" ? record.cost : 0;
      const tokens = typeof record.modelTokens === "number" ? record.modelTokens : 0;

      totalCostUsd += cost;
      totalTokens += tokens;

      const day = toDayKey(record.createdAtMs);
      const current = timelineMap.get(day) ?? {
        requestCount: 0,
        totalTokens: 0,
        totalCost: 0
      };
      current.requestCount += 1;
      current.totalTokens += tokens;
      current.totalCost += cost;
      timelineMap.set(day, current);
    }

    const timeline = [...timelineMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, point]) => ({
        day,
        requestCount: point.requestCount,
        totalTokens: point.totalTokens,
        totalCost: Number(point.totalCost.toFixed(6))
      }));

    return {
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
      totalTokens,
      requestCount,
      timeline
    };
  }
}
