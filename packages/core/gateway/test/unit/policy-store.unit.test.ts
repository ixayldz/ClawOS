import { describe, expect, it } from "vitest";

import { InMemoryPolicyRuleStore } from "../../src/policy/store.js";

describe("InMemoryPolicyRuleStore", () => {
  it("matches ABAC fields including outsideBusinessHours", async () => {
    const store = new InMemoryPolicyRuleStore();
    const created = await store.upsert({
      name: "deny-offhours-finance",
      action: "deny",
      reason: "Finance API is blocked off-hours",
      match: {
        toolNameContains: "http.get",
        channel: "slack",
        role: "operator",
        dataClass: "internal",
        outsideBusinessHours: true
      }
    });

    const decision = await store.evaluate({
      toolName: "http.get",
      content: "fetch finance report",
      channel: "slack",
      role: "operator",
      dataClass: "internal",
      outsideBusinessHours: true
    });

    expect(decision).not.toBeNull();
    expect(decision?.ruleId).toBe(created.id);
    expect(decision?.action).toBe("deny");
  });

  it("does not match when outsideBusinessHours condition differs", async () => {
    const store = new InMemoryPolicyRuleStore();
    await store.upsert({
      name: "approve-offhours-delete",
      action: "require_approval",
      reason: "Delete requires approval off-hours",
      match: {
        toolNameContains: "fs.delete",
        outsideBusinessHours: true
      }
    });

    const decision = await store.evaluate({
      toolName: "fs.delete",
      content: "delete old files",
      channel: "webchat",
      role: "admin",
      outsideBusinessHours: false
    });

    expect(decision).toBeNull();
  });
});
