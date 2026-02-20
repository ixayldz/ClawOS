import type {
  OTelConfigRecord,
  OTelMetricsSnapshot,
  UpdateOTelConfigRequest
} from "@clawos/shared-types";

interface TraceStageRecord {
  stage: string;
  status: string;
  timestamp: number;
}

interface TraceRecord {
  workspaceId: string;
  traceId: string;
  action: string;
  startedAtMs: number;
  endedAtMs?: number;
  stages: TraceStageRecord[];
}

interface WorkspaceMetricsState {
  latencies: number[];
  totalExecutions: number;
  successCount: number;
  deniedCount: number;
  errorCount: number;
  timeoutCount: number;
  totalToolCalls: number;
  totalModelTokens: number;
  totalCost: number;
}

function defaultConfig(workspaceId: string): OTelConfigRecord {
  return {
    workspaceId,
    enabled: false,
    serviceName: "clawos-gateway",
    sampleRate: 1,
    headers: {},
    updatedAtMs: 0
  };
}

function defaultMetricsState(): WorkspaceMetricsState {
  return {
    latencies: [],
    totalExecutions: 0,
    successCount: 0,
    deniedCount: 0,
    errorCount: 0,
    timeoutCount: 0,
    totalToolCalls: 0,
    totalModelTokens: 0,
    totalCost: 0
  };
}

function calculateP95(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[index] ?? 0;
}

export class InMemoryOTelStore {
  private readonly configs = new Map<string, OTelConfigRecord>();
  private readonly traces = new Map<string, TraceRecord>();
  private readonly metrics = new Map<string, WorkspaceMetricsState>();

  getConfig(workspaceId: string): OTelConfigRecord {
    const existing = this.configs.get(workspaceId);
    if (existing) {
      return {
        ...existing,
        headers: { ...existing.headers }
      };
    }

    const created = defaultConfig(workspaceId);
    this.configs.set(workspaceId, created);
    return {
      ...created,
      headers: {}
    };
  }

  updateConfig(
    workspaceId: string,
    input: UpdateOTelConfigRequest,
    updatedByUserId: string
  ): OTelConfigRecord {
    const current = this.getConfig(workspaceId);
    const updated: OTelConfigRecord = {
      ...current,
      ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
      ...(input.endpoint !== undefined ? { endpoint: input.endpoint.trim() } : {}),
      ...(input.serviceName !== undefined ? { serviceName: input.serviceName.trim() } : {}),
      ...(typeof input.sampleRate === "number" && Number.isFinite(input.sampleRate)
        ? { sampleRate: Math.max(0, Math.min(1, input.sampleRate)) }
        : {}),
      ...(input.headers ? { headers: { ...input.headers } } : {}),
      updatedAtMs: Date.now(),
      updatedByUserId
    };

    this.configs.set(workspaceId, updated);
    return {
      ...updated,
      headers: { ...updated.headers }
    };
  }

  startTrace(workspaceId: string, traceId: string, action: string): void {
    this.traces.set(traceId, {
      workspaceId,
      traceId,
      action,
      startedAtMs: Date.now(),
      stages: []
    });
  }

  recordStage(traceId: string, stage: string, status: string): void {
    const trace = this.traces.get(traceId);
    if (!trace) {
      return;
    }

    trace.stages.push({
      stage,
      status,
      timestamp: Date.now()
    });
  }

  endTrace(traceId: string): void {
    const trace = this.traces.get(traceId);
    if (!trace) {
      return;
    }
    trace.endedAtMs = Date.now();
  }

  finishExecution(workspaceId: string, input: {
    status: "success" | "denied" | "error" | "timeout" | "pending";
    latencyMs: number;
    toolCalls?: number;
    modelTokens?: number;
    cost?: number;
  }): void {
    const state = this.metrics.get(workspaceId) ?? defaultMetricsState();
    state.totalExecutions += 1;
    state.latencies.push(input.latencyMs);
    if (state.latencies.length > 1000) {
      state.latencies.shift();
    }

    switch (input.status) {
      case "success":
        state.successCount += 1;
        break;
      case "denied":
        state.deniedCount += 1;
        break;
      case "timeout":
        state.timeoutCount += 1;
        break;
      case "error":
        state.errorCount += 1;
        break;
      default:
        break;
    }

    if (typeof input.toolCalls === "number") {
      state.totalToolCalls += input.toolCalls;
    }
    if (typeof input.modelTokens === "number") {
      state.totalModelTokens += input.modelTokens;
    }
    if (typeof input.cost === "number") {
      state.totalCost += input.cost;
    }

    this.metrics.set(workspaceId, state);
  }

  getMetricsSnapshot(workspaceId: string): OTelMetricsSnapshot {
    const state = this.metrics.get(workspaceId) ?? defaultMetricsState();
    const totalLatency = state.latencies.reduce((sum, latency) => sum + latency, 0);
    const averageLatencyMs = state.latencies.length > 0 ? totalLatency / state.latencies.length : 0;

    return {
      generatedAtMs: Date.now(),
      totalExecutions: state.totalExecutions,
      successCount: state.successCount,
      deniedCount: state.deniedCount,
      errorCount: state.errorCount,
      timeoutCount: state.timeoutCount,
      averageLatencyMs: Number(averageLatencyMs.toFixed(2)),
      p95LatencyMs: Number(calculateP95(state.latencies).toFixed(2)),
      totalToolCalls: state.totalToolCalls,
      totalModelTokens: state.totalModelTokens,
      totalCost: Number(state.totalCost.toFixed(6))
    };
  }

  countActiveTraces(workspaceId: string): number {
    let count = 0;
    for (const trace of this.traces.values()) {
      if (trace.workspaceId === workspaceId && trace.endedAtMs === undefined) {
        count += 1;
      }
    }

    return count;
  }
}
