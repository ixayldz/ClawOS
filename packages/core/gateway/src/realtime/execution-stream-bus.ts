import type { AgentExecutionEvent } from "@clawos/agent";

type StreamSink = (event: ExecutionStreamEvent) => void;

export type ExecutionTerminalStatus = "processing" | "pending_approval" | "denied" | "error" | "timeout";
export type ExecutionStage = "scan" | "plan" | "policy" | "firewall" | "sandbox";
export type ExecutionStageStatus = "started" | "passed" | "failed";

export interface ExecutionStagePayload {
  stage: ExecutionStage;
  status: ExecutionStageStatus;
  code?: string;
  reason?: string;
  toolName?: string;
  [key: string]: unknown;
}

export interface ExecutionStreamEvent {
  traceId: string;
  type: "agent_event" | "status" | "stage";
  timestamp: number;
  payload: Record<string, unknown>;
}

export interface ExecutionStreamBusOptions {
  maxEventsPerTrace?: number;
  historyTtlMs?: number;
}

interface TraceStreamState {
  events: ExecutionStreamEvent[];
  subscribers: Map<string, StreamSink>;
  touchedAtMs: number;
}

const DEFAULT_MAX_EVENTS_PER_TRACE = 256;
const DEFAULT_HISTORY_TTL_MS = 5 * 60 * 1000;

function createSubscriptionId(): string {
  return `stream_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (!value || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }

  return Math.floor(value);
}

export class ExecutionStreamBus {
  private readonly streams = new Map<string, TraceStreamState>();
  private readonly maxEventsPerTrace: number;
  private readonly historyTtlMs: number;

  constructor(options: ExecutionStreamBusOptions = {}) {
    this.maxEventsPerTrace = normalizeLimit(options.maxEventsPerTrace, DEFAULT_MAX_EVENTS_PER_TRACE);
    this.historyTtlMs = normalizeLimit(options.historyTtlMs, DEFAULT_HISTORY_TTL_MS);
  }

  publishAgentEvents(traceId: string, events: AgentExecutionEvent[]): void {
    for (const event of events) {
      this.publish(traceId, "agent_event", {
        event
      });
    }
  }

  publishStatus(
    traceId: string,
    status: ExecutionTerminalStatus,
    details?: Record<string, unknown>
  ): ExecutionStreamEvent {
    return this.publish(traceId, "status", {
      status,
      ...(details ? details : {})
    });
  }

  publishStage(traceId: string, payload: ExecutionStagePayload): ExecutionStreamEvent {
    return this.publish(traceId, "stage", payload);
  }

  replay(traceId: string): ExecutionStreamEvent[] {
    this.pruneStale();
    const state = this.streams.get(traceId);
    if (!state) {
      return [];
    }

    state.touchedAtMs = Date.now();
    return [...state.events];
  }

  subscribe(traceId: string, sink: StreamSink): () => void {
    this.pruneStale();
    const state = this.getOrCreateTraceState(traceId);
    const id = createSubscriptionId();
    state.subscribers.set(id, sink);

    return () => {
      const next = this.streams.get(traceId);
      if (!next) {
        return;
      }

      next.subscribers.delete(id);
      next.touchedAtMs = Date.now();
      this.maybeDeleteTrace(traceId, next);
    };
  }

  private publish(
    traceId: string,
    type: ExecutionStreamEvent["type"],
    payload: Record<string, unknown>
  ): ExecutionStreamEvent {
    this.pruneStale();
    const event: ExecutionStreamEvent = {
      traceId,
      type,
      payload,
      timestamp: Date.now()
    };

    const state = this.getOrCreateTraceState(traceId);
    state.events.push(event);
    if (state.events.length > this.maxEventsPerTrace) {
      state.events.splice(0, state.events.length - this.maxEventsPerTrace);
    }
    state.touchedAtMs = Date.now();

    for (const sink of state.subscribers.values()) {
      sink(event);
    }

    return event;
  }

  private getOrCreateTraceState(traceId: string): TraceStreamState {
    const existing = this.streams.get(traceId);
    if (existing) {
      return existing;
    }

    const created: TraceStreamState = {
      events: [],
      subscribers: new Map<string, StreamSink>(),
      touchedAtMs: Date.now()
    };
    this.streams.set(traceId, created);
    return created;
  }

  private pruneStale(): void {
    const now = Date.now();
    for (const [traceId, state] of this.streams.entries()) {
      const stale = now - state.touchedAtMs > this.historyTtlMs;
      if (stale && state.subscribers.size === 0) {
        this.streams.delete(traceId);
      }
    }
  }

  private maybeDeleteTrace(traceId: string, state: TraceStreamState): void {
    if (state.subscribers.size > 0) {
      return;
    }

    const stale = Date.now() - state.touchedAtMs > this.historyTtlMs;
    if (stale) {
      this.streams.delete(traceId);
    }
  }
}
