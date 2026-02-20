import { describe, expect, it } from "vitest";

import { AdminEventBus } from "../../src/realtime/admin-event-bus.js";

describe("AdminEventBus", () => {
  it("publishes events to active subscribers", () => {
    const bus = new AdminEventBus();
    const received: string[] = [];

    const unsubscribe = bus.subscribe((event) => {
      received.push(event.type);
    });

    bus.publish("message.execution", {
      traceId: "trace-1",
      status: "success"
    });
    unsubscribe();
    bus.publish("audit.appended", {
      traceId: "trace-1",
      action: "messages.execute"
    });

    expect(received).toEqual(["message.execution"]);
  });
});
