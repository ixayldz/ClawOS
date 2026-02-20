import { describe, expect, it } from "vitest";

import { InMemoryAuditRetentionPolicyStore } from "../../src/audit/retention-store.js";

describe("InMemoryAuditRetentionPolicyStore", () => {
  it("returns default limited policy", () => {
    const store = new InMemoryAuditRetentionPolicyStore();
    const policy = store.getPolicy("workspace-1");

    expect(policy.workspaceId).toBe("workspace-1");
    expect(policy.mode).toBe("limited");
    expect(policy.retentionDays).toBe(30);
  });

  it("updates policy between limited and unlimited modes", () => {
    const store = new InMemoryAuditRetentionPolicyStore();

    const unlimited = store.updatePolicy("workspace-1", { mode: "unlimited" }, "admin-1");
    expect(unlimited.mode).toBe("unlimited");
    expect(unlimited.retentionDays).toBeUndefined();

    const limited = store.updatePolicy(
      "workspace-1",
      { mode: "limited", retentionDays: 120.8 },
      "admin-1"
    );
    expect(limited.mode).toBe("limited");
    expect(limited.retentionDays).toBe(120);
  });
});
