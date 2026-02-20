import { describe, expect, it } from "vitest";

import { ExecutionStreamBus } from "../../src/realtime/execution-stream-bus.js";

describe("ExecutionStreamBus", () => {
  it("stores and replays published events", () => {
    const bus = new ExecutionStreamBus();
    bus.publishAgentEvents("trace-1", [
      {
        type: "plan_created",
        traceId: "trace-1",
        timestamp: Date.now(),
        payload: {
          planId: "plan-1"
        }
      }
    ]);
    bus.publishStatus("trace-1", "processing", {
      status: "processing"
    });

    const replay = bus.replay("trace-1");
    expect(replay.length).toBe(2);
    expect(replay[0]?.type).toBe("agent_event");
    expect(replay[1]?.type).toBe("status");
  });

  it("notifies subscribers on new events", () => {
    const bus = new ExecutionStreamBus();
    const received: string[] = [];

    const unsubscribe = bus.subscribe("trace-2", (event) => {
      received.push(event.type);
    });

    bus.publishStatus("trace-2", "pending_approval", {
      reason: "Approval required"
    });
    unsubscribe();
    bus.publishStatus("trace-2", "processing", {
      status: "processing"
    });

    expect(received).toEqual(["status"]);
  });

  it("publishes stage events for pipeline transitions", () => {
    const bus = new ExecutionStreamBus();
    bus.publishStage("trace-stage", {
      stage: "scan",
      status: "started"
    });

    const replay = bus.replay("trace-stage");
    expect(replay).toHaveLength(1);
    expect(replay[0]?.type).toBe("stage");
    const payload = replay[0]?.payload;
    expect(payload?.stage).toBe("scan");
    expect(payload?.status).toBe("started");
  });
});
