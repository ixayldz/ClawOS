import { describe, expect, it } from "vitest";

import { InMemoryDlpRuleStore } from "../../src/security/dlp/store.js";

describe("InMemoryDlpRuleStore", () => {
  it("masks matched content when rule action is mask", () => {
    const store = new InMemoryDlpRuleStore();
    store.upsert("workspace-1", {
      name: "mask-email",
      action: "mask",
      pattern: "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+",
      replaceWith: "[EMAIL]"
    });

    const result = store.scan("workspace-1", {
      user: "alice@example.com"
    });

    expect(result.blocked).toBe(false);
    expect(result.matchedRules.length).toBeGreaterThan(0);
    expect(result.redactedOutput).toEqual({
      user: "[EMAIL]"
    });
  });

  it("blocks payload when a deny rule matches", () => {
    const store = new InMemoryDlpRuleStore();
    const rule = store.upsert("workspace-1", {
      name: "deny-ssn",
      action: "deny",
      pattern: "\\b\\d{3}-\\d{2}-\\d{4}\\b"
    });

    const result = store.scan("workspace-1", "customer ssn 123-45-6789");
    expect(result.blocked).toBe(true);
    expect(result.matchedRules).toContain(rule.id);
  });
});
