import type {
  WorkflowDebugAbortResponse,
  WorkflowDebugCreateSessionRequest,
  WorkflowDebugCreateSessionResponse,
  WorkflowDebugEvent,
  WorkflowDebugSessionRecord,
  WorkflowDebugStepResponse,
  WorkflowDryRunRequest,
  WorkflowDryRunResponse,
  WorkflowDryRunStepResult
} from "@clawos/shared-types";

import { validateWorkflowSource } from "./dsl.js";

interface InternalWorkflowDebugSession {
  session: WorkflowDebugSessionRecord;
  workflow: NonNullable<ReturnType<typeof validateWorkflowSource>["workflow"]>;
  mockResults: Record<string, unknown>;
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function cloneRecord<T>(input: T): T {
  return structuredClone(input);
}

export class InMemoryWorkflowDebugStore {
  private readonly byWorkspace = new Map<string, Map<string, InternalWorkflowDebugSession>>();

  dryRun(input: WorkflowDryRunRequest): WorkflowDryRunResponse {
    const validated = validateWorkflowSource({
      format: input.format,
      source: input.source
    });
    if (!validated.valid || !validated.workflow) {
      return {
        valid: false,
        issues: validated.issues ?? ["Workflow validation failed"],
        steps: []
      };
    }

    return {
      valid: true,
      workflow: cloneRecord(validated.workflow),
      steps: validated.workflow.steps.map((step) => this.simulateStep(step.id, step.tool, input.mockResults))
    };
  }

  createSession(
    workspaceId: string,
    input: WorkflowDebugCreateSessionRequest
  ): WorkflowDebugCreateSessionResponse {
    const dryRun = this.dryRun({
      format: input.format,
      source: input.source,
      ...(input.mockResults ? { mockResults: input.mockResults } : {})
    });

    if (!dryRun.valid || !dryRun.workflow) {
      return {
        session: this.buildInvalidSession(workspaceId),
        preview: [],
        ...(dryRun.issues ? { issues: dryRun.issues } : {})
      };
    }

    const now = Date.now();
    const session: WorkflowDebugSessionRecord = {
      id: createId("wfdbg"),
      workspaceId,
      status: "running",
      workflowName: dryRun.workflow.name,
      workflowVersion: dryRun.workflow.version,
      currentStepIndex: 0,
      breakpoints: input.breakpoints ?? [],
      createdAtMs: now,
      updatedAtMs: now
    };
    const internal: InternalWorkflowDebugSession = {
      session,
      workflow: dryRun.workflow,
      mockResults: input.mockResults ?? {}
    };

    this.ensureWorkspace(workspaceId).set(session.id, internal);
    return {
      session: cloneRecord(session),
      preview: dryRun.steps
    };
  }

  stepSession(workspaceId: string, sessionId: string): WorkflowDebugStepResponse | null {
    const workspace = this.byWorkspace.get(workspaceId);
    const internal = workspace?.get(sessionId);
    if (!internal) {
      return null;
    }

    const step = internal.workflow.steps[internal.session.currentStepIndex];
    if (!step) {
      internal.session = {
        ...internal.session,
        status: "completed",
        updatedAtMs: Date.now()
      };
      workspace?.set(sessionId, internal);
      return {
        session: cloneRecord(internal.session),
        event: {
          stepId: "done",
          index: internal.session.currentStepIndex,
          status: "completed",
          output: {
            message: "Workflow execution completed"
          }
        }
      };
    }

    const isBreakpoint = internal.session.breakpoints.includes(step.id);
    if (internal.session.status === "running" && isBreakpoint) {
      internal.session = {
        ...internal.session,
        status: "paused",
        updatedAtMs: Date.now()
      };
      workspace?.set(sessionId, internal);
      return {
        session: cloneRecord(internal.session),
        event: {
          stepId: step.id,
          index: internal.session.currentStepIndex,
          status: "breakpoint",
          output: {
            tool: step.tool
          }
        }
      };
    }

    const event: WorkflowDebugEvent = {
      stepId: step.id,
      index: internal.session.currentStepIndex,
      status: "executed",
      output:
        Object.prototype.hasOwnProperty.call(internal.mockResults, step.id) &&
        internal.mockResults[step.id] !== undefined
          ? internal.mockResults[step.id]
          : {
              simulated: true,
              tool: step.tool
            }
    };

    const nextIndex = internal.session.currentStepIndex + 1;
    const nextStatus = nextIndex >= internal.workflow.steps.length ? "completed" : "running";
    internal.session = {
      ...internal.session,
      status: nextStatus,
      currentStepIndex: nextIndex,
      updatedAtMs: Date.now()
    };
    workspace?.set(sessionId, internal);

    return {
      session: cloneRecord(internal.session),
      event
    };
  }

  abortSession(workspaceId: string, sessionId: string): WorkflowDebugAbortResponse | null {
    const workspace = this.byWorkspace.get(workspaceId);
    const internal = workspace?.get(sessionId);
    if (!internal) {
      return null;
    }

    internal.session = {
      ...internal.session,
      status: "aborted",
      updatedAtMs: Date.now()
    };
    workspace?.set(sessionId, internal);

    return {
      session: cloneRecord(internal.session)
    };
  }

  private simulateStep(
    stepId: string,
    tool: string,
    mockResults?: Record<string, unknown>
  ): WorkflowDryRunStepResult {
    if (mockResults && Object.prototype.hasOwnProperty.call(mockResults, stepId)) {
      return {
        stepId,
        tool,
        status: "simulated",
        output: mockResults[stepId]
      };
    }

    return {
      stepId,
      tool,
      status: "simulated",
      output: {
        simulated: true,
        tool
      }
    };
  }

  private buildInvalidSession(workspaceId: string): WorkflowDebugSessionRecord {
    const now = Date.now();
    return {
      id: createId("wfdbg_invalid"),
      workspaceId,
      status: "aborted",
      workflowName: "invalid",
      workflowVersion: "v1",
      currentStepIndex: 0,
      breakpoints: [],
      createdAtMs: now,
      updatedAtMs: now
    };
  }

  private ensureWorkspace(workspaceId: string): Map<string, InternalWorkflowDebugSession> {
    const workspace = this.byWorkspace.get(workspaceId);
    if (workspace) {
      return workspace;
    }

    const created = new Map<string, InternalWorkflowDebugSession>();
    this.byWorkspace.set(workspaceId, created);
    return created;
  }
}
