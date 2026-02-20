import { describe, expect, it } from "vitest";

import { InMemoryOTelStore } from "../../src/observability/otel/store.js";

describe("InMemoryOTelStore", () => {
  it("tracks active traces", () => {
    const store = new InMemoryOTelStore();
    store.startTrace("workspace-1", "trace-1", "messages.execute");
    store.recordStage("trace-1", "scan", "passed");

    expect(store.countActiveTraces("workspace-1")).toBe(1);

    store.endTrace("trace-1");
    expect(store.countActiveTraces("workspace-1")).toBe(0);
  });

  it("aggregates execution metrics", () => {
    const store = new InMemoryOTelStore();
    store.finishExecution("workspace-1", {
      status: "success",
      latencyMs: 120,
      toolCalls: 2,
      modelTokens: 300,
      cost: 0.004
    });
    store.finishExecution("workspace-1", {
      status: "denied",
      latencyMs: 80
    });

    const metrics = store.getMetricsSnapshot("workspace-1");
    expect(metrics.totalExecutions).toBe(2);
    expect(metrics.successCount).toBe(1);
    expect(metrics.deniedCount).toBe(1);
    expect(metrics.totalToolCalls).toBe(2);
    expect(metrics.totalModelTokens).toBe(300);
    expect(metrics.totalCost).toBe(0.004);
  });
});
