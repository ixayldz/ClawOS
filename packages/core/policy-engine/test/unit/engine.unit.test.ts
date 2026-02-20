import { describe, expect, it } from "vitest";

import { PolicyEngine } from "../../src/engine.js";
import type { PolicyRequest } from "../../src/types.js";

const engine = new PolicyEngine();

function buildRequest(overrides: Partial<PolicyRequest> = {}): PolicyRequest {
  return {
    userId: "user-1",
    role: "operator",
    channel: "webchat",
    toolName: "notes.echo",
    ...overrides
  };
}

describe("PolicyEngine", () => {
  it("denies viewer role", () => {
    const decision = engine.evaluate(
      buildRequest({
        role: "viewer"
      })
    );

    expect(decision.action).toBe("deny");
  });

  it("requires approval for destructive tools", () => {
    const decision = engine.evaluate(
      buildRequest({
        toolName: "fs.delete",
        destructive: true
      })
    );

    expect(decision.action).toBe("require_approval");
  });

  it("allows safe echo tool and returns manifest", () => {
    const decision = engine.evaluate(buildRequest());

    expect(decision.action).toBe("allow");
    expect(decision.manifest?.allowedTools).toContain("notes.echo");
  });
});

