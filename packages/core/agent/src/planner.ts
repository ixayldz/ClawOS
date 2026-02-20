import type { AgentPlan, AgentPlanStep } from "./types.js";

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

export interface PlanInput {
  traceId: string;
  content: string;
}

export type StepFactory = (
  content: string
) => Omit<AgentPlanStep, "id" | "type"> | Array<Omit<AgentPlanStep, "id" | "type">>;

export class AgentPlanner {
  create(input: PlanInput, stepFactory: StepFactory): AgentPlan {
    const built = stepFactory(input.content);
    const steps = Array.isArray(built) ? built : [built];
    const planSteps: AgentPlanStep[] = steps.map((step) => ({
      id: createId("step"),
      type: "tool_call",
      toolName: step.toolName,
      input: step.input,
      ...(step.metadata ? { metadata: step.metadata } : {})
    }));

    return {
      id: createId("plan"),
      traceId: input.traceId,
      steps: planSteps,
      createdAtMs: Date.now()
    };
  }
}
