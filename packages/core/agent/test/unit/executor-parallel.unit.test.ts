import { describe, expect, it } from "vitest";

import { AgentExecutor } from "../../src/executor.js";
import type { AgentPlan } from "../../src/types.js";

describe("AgentExecutor parallel groups", () => {
  it("executes grouped steps in parallel and completes", async () => {
    const executor = new AgentExecutor();
    const plan: AgentPlan = {
      id: "plan-1",
      traceId: "trace-1",
      createdAtMs: Date.now(),
      steps: [
        {
          id: "step-1",
          type: "tool_call",
          toolName: "notes.echo",
          input: {
            text: "a"
          },
          metadata: {
            parallelGroup: "pg-1",
            subAgentId: "sub-1"
          }
        },
        {
          id: "step-2",
          type: "tool_call",
          toolName: "notes.echo",
          input: {
            text: "b"
          },
          metadata: {
            parallelGroup: "pg-1",
            subAgentId: "sub-2"
          }
        }
      ]
    };

    const result = await executor.run(plan, async () => ({
      outcome: "completed"
    }));

    expect(result.status).toBe("processing");
    const started = result.events.filter((event) => event.type === "step_started");
    const completed = result.events.filter((event) => event.type === "step_completed");
    expect(started).toHaveLength(2);
    expect(completed).toHaveLength(2);
  });
});
