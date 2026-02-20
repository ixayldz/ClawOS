import { AgentExecutor, type StepExecutor } from "./executor.js";
import { AgentPlanner, type StepFactory } from "./planner.js";
import type { AgentExecutionResult, AgentPlan } from "./types.js";
import { PromptHardeningError, SystemPromptHardener } from "./security/system-prompt-hardener.js";

export interface RuntimeInput {
  traceId: string;
  content: string;
  systemPrompt?: string;
  systemPromptMode?: "strict" | "compat";
  allowPromptOverride?: boolean;
}

export interface RuntimeExecutionContext {
  stepFactory: StepFactory;
  stepExecutor: StepExecutor;
}

export interface RuntimeOutput {
  plan: AgentPlan;
  result: AgentExecutionResult;
}

export class AgentRuntime {
  private readonly hardener: SystemPromptHardener;

  constructor(
    private readonly planner = new AgentPlanner(),
    private readonly executor = new AgentExecutor()
  ) {
    this.hardener = new SystemPromptHardener();
  }

  async execute(input: RuntimeInput, context: RuntimeExecutionContext): Promise<RuntimeOutput> {
    let hardenedContent: string;
    try {
      hardenedContent = this.hardener.hardenCompletionInput({
        prompt: input.content,
        model: "runtime/internal",
        ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
        ...(input.systemPromptMode ? { systemPromptMode: input.systemPromptMode } : {}),
        ...(input.allowPromptOverride !== undefined
          ? { allowPromptOverride: input.allowPromptOverride }
          : {})
      }).prompt;
    } catch (error) {
      if (error instanceof PromptHardeningError) {
        return {
          plan: {
            id: "plan_blocked",
            traceId: input.traceId,
            steps: [],
            createdAtMs: Date.now()
          },
          result: this.buildDeniedResult(input.traceId, error.message)
        };
      }

      throw error;
    }

    const plan = this.planner.create(
      {
        traceId: input.traceId,
        content: hardenedContent
      },
      context.stepFactory
    );

    const result = await this.executor.run(plan, context.stepExecutor);
    return {
      plan,
      result
    };
  }

  private buildDeniedResult(traceId: string, reason: string): AgentExecutionResult {
    return {
      status: "denied",
      reason,
      events: [
        {
          type: "error",
          traceId,
          timestamp: Date.now(),
          payload: {
            reason
          }
        }
      ]
    };
  }
}
