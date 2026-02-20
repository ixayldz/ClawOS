import type {
  AgentExecutionEvent,
  AgentExecutionResult,
  AgentPlan,
  AgentPlanStep,
  AgentStepExecutionResult
} from "./types.js";

export type StepExecutor = (step: AgentPlanStep) => Promise<AgentStepExecutionResult>;

function buildEvent(
  type: AgentExecutionEvent["type"],
  traceId: string,
  payload?: Record<string, unknown>
): AgentExecutionEvent {
  return {
    type,
    traceId,
    timestamp: Date.now(),
    ...(payload ? { payload } : {})
  };
}

function getParallelGroup(step: AgentPlanStep): string | undefined {
  const group = step.metadata?.parallelGroup;
  return typeof group === "string" && group.trim().length > 0 ? group : undefined;
}

function getSubAgentId(step: AgentPlanStep): string | undefined {
  const subAgentId = step.metadata?.subAgentId;
  return typeof subAgentId === "string" && subAgentId.trim().length > 0 ? subAgentId : undefined;
}

interface OutcomeWithStep {
  step: AgentPlanStep;
  result: AgentStepExecutionResult;
}

export class AgentExecutor {
  async run(plan: AgentPlan, stepExecutor: StepExecutor): Promise<AgentExecutionResult> {
    const events: AgentExecutionEvent[] = [
      buildEvent("plan_created", plan.traceId, {
        planId: plan.id,
        stepCount: plan.steps.length
      })
    ];

    for (let index = 0; index < plan.steps.length; index += 1) {
      const step = plan.steps[index];
      if (!step) {
        continue;
      }

      const group = getParallelGroup(step);
      if (group) {
        const groupSteps: AgentPlanStep[] = [step];
        while (index + groupSteps.length < plan.steps.length) {
          const candidate = plan.steps[index + groupSteps.length];
          if (!candidate) {
            break;
          }

          if (getParallelGroup(candidate) !== group) {
            break;
          }

          groupSteps.push(candidate);
        }

        for (const groupStep of groupSteps) {
          events.push(
            buildEvent("step_started", plan.traceId, {
              stepId: groupStep.id,
              toolName: groupStep.toolName,
              ...(getSubAgentId(groupStep) ? { subAgentId: getSubAgentId(groupStep) } : {}),
              parallelGroup: group
            })
          );
        }

        const results = await Promise.all(
          groupSteps.map(async (groupStep): Promise<OutcomeWithStep> => ({
            step: groupStep,
            result: await stepExecutor(groupStep)
          }))
        );

        for (const { step: groupStep, result } of results) {
          if (result.outcome === "approval_required") {
            events.push(
              buildEvent("approval_required", plan.traceId, {
                stepId: groupStep.id,
                ...(getSubAgentId(groupStep) ? { subAgentId: getSubAgentId(groupStep) } : {}),
                ...(result.approvalId ? { approvalId: result.approvalId } : {}),
                ...(result.reason ? { reason: result.reason } : {})
              })
            );
            return {
              status: "pending_approval",
              ...(result.reason ? { reason: result.reason } : {}),
              ...(result.approvalId ? { approvalId: result.approvalId } : {}),
              events
            };
          }

          if (result.outcome === "denied") {
            events.push(
              buildEvent("error", plan.traceId, {
                stepId: groupStep.id,
                ...(getSubAgentId(groupStep) ? { subAgentId: getSubAgentId(groupStep) } : {}),
                reason: result.reason ?? "Denied"
              })
            );
            return {
              status: "denied",
              ...(result.reason ? { reason: result.reason } : {}),
              events
            };
          }

          if (result.outcome === "error") {
            events.push(
              buildEvent("error", plan.traceId, {
                stepId: groupStep.id,
                ...(getSubAgentId(groupStep) ? { subAgentId: getSubAgentId(groupStep) } : {}),
                reason: result.reason ?? "Execution failed"
              })
            );
            return {
              status: "error",
              ...(result.reason ? { reason: result.reason } : {}),
              events
            };
          }
        }

        for (const { step: groupStep } of results) {
          events.push(
            buildEvent("step_completed", plan.traceId, {
              stepId: groupStep.id,
              toolName: groupStep.toolName,
              ...(getSubAgentId(groupStep) ? { subAgentId: getSubAgentId(groupStep) } : {}),
              parallelGroup: group
            })
          );
        }

        index += groupSteps.length - 1;
        continue;
      }

      events.push(
        buildEvent("step_started", plan.traceId, {
          stepId: step.id,
          toolName: step.toolName,
          ...(getSubAgentId(step) ? { subAgentId: getSubAgentId(step) } : {})
        })
      );

      const result = await stepExecutor(step);
      if (result.outcome === "approval_required") {
        events.push(
          buildEvent("approval_required", plan.traceId, {
            stepId: step.id,
            ...(getSubAgentId(step) ? { subAgentId: getSubAgentId(step) } : {}),
            ...(result.approvalId ? { approvalId: result.approvalId } : {}),
            ...(result.reason ? { reason: result.reason } : {})
          })
        );
        return {
          status: "pending_approval",
          ...(result.reason ? { reason: result.reason } : {}),
          ...(result.approvalId ? { approvalId: result.approvalId } : {}),
          events
        };
      }

      if (result.outcome === "denied") {
        events.push(
          buildEvent("error", plan.traceId, {
            stepId: step.id,
            ...(getSubAgentId(step) ? { subAgentId: getSubAgentId(step) } : {}),
            reason: result.reason ?? "Denied"
          })
        );
        return {
          status: "denied",
          ...(result.reason ? { reason: result.reason } : {}),
          events
        };
      }

      if (result.outcome === "error") {
        events.push(
          buildEvent("error", plan.traceId, {
            stepId: step.id,
            ...(getSubAgentId(step) ? { subAgentId: getSubAgentId(step) } : {}),
            reason: result.reason ?? "Execution failed"
          })
        );
        return {
          status: "error",
          ...(result.reason ? { reason: result.reason } : {}),
          events
        };
      }

      events.push(
        buildEvent("step_completed", plan.traceId, {
          stepId: step.id,
          toolName: step.toolName,
          ...(getSubAgentId(step) ? { subAgentId: getSubAgentId(step) } : {})
        })
      );
    }

    events.push(buildEvent("done", plan.traceId));
    return {
      status: "processing",
      events
    };
  }
}
