export interface AgentPlanStep {
  id: string;
  type: "tool_call";
  toolName: string;
  input: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface AgentPlan {
  id: string;
  traceId: string;
  steps: AgentPlanStep[];
  createdAtMs: number;
}

export type AgentExecutionEventType =
  | "plan_created"
  | "step_started"
  | "step_completed"
  | "approval_required"
  | "done"
  | "error";

export interface AgentExecutionEvent {
  type: AgentExecutionEventType;
  traceId: string;
  timestamp: number;
  payload?: Record<string, unknown>;
}

export interface AgentStepExecutionResult {
  outcome: "completed" | "approval_required" | "denied" | "error";
  output?: unknown;
  reason?: string;
  approvalId?: string;
}

export interface AgentExecutionResult {
  status: "processing" | "pending_approval" | "denied" | "error";
  reason?: string;
  approvalId?: string;
  events: AgentExecutionEvent[];
}
