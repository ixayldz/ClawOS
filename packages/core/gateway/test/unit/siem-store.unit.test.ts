import { describe, expect, it } from "vitest";

import { InMemorySiemStore } from "../../src/observability/siem/store.js";

describe("InMemorySiemStore", () => {
  it("does not dispatch when siem is disabled", () => {
    const store = new InMemorySiemStore();
    const delivery = store.dispatchAuditRecord("workspace-1", {
      id: "audit-1",
      traceId: "trace-1",
      workspaceId: "workspace-1",
      action: "messages.execute",
      status: "success",
      createdAtMs: Date.now(),
      redactionApplied: true
    });

    expect(delivery).toBeNull();
  });

  it("creates delivery records when enabled", () => {
    const store = new InMemorySiemStore();
    store.updateConfig(
      "workspace-1",
      {
        enabled: true,
        endpoint: "https://siem.example.com/events"
      },
      "admin-1"
    );

    const delivery = store.dispatchAuditRecord("workspace-1", {
      id: "audit-2",
      traceId: "trace-2",
      workspaceId: "workspace-1",
      action: "messages.execute",
      status: "success",
      createdAtMs: Date.now(),
      redactionApplied: true
    });

    expect(delivery).not.toBeNull();
    expect(delivery?.status).toBe("delivered");
    expect(store.listRecentDeliveries("workspace-1").length).toBe(1);
  });
});
