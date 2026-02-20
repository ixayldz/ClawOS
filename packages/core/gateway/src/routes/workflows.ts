import type {
  WorkflowDebugAbortResponse,
  WorkflowDebugCreateSessionRequest,
  WorkflowDebugCreateSessionResponse,
  WorkflowDebugStepResponse,
  WorkflowDryRunRequest,
  WorkflowDryRunResponse,
  WorkflowVisualizeRequest,
  WorkflowVisualizeResponse,
  WorkflowValidateRequest,
  WorkflowValidateResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";
import type { InMemoryWorkflowDebugStore } from "../workflow/debug-store.js";
import { validateWorkflowSource, visualizeWorkflowSource } from "../workflow/dsl.js";

const validateBodySchema = z.object({
  format: z.enum(["yaml", "json"]),
  source: z.string().min(1)
});

const dryRunBodySchema = z.object({
  format: z.enum(["yaml", "json"]),
  source: z.string().min(1),
  mockResults: z.record(z.string(), z.unknown()).optional()
});

const debugCreateBodySchema = z.object({
  format: z.enum(["yaml", "json"]),
  source: z.string().min(1),
  breakpoints: z.array(z.string().trim().min(1)).optional(),
  mockResults: z.record(z.string(), z.unknown()).optional()
});

const debugSessionParamsSchema = z.object({
  sessionId: z.string().trim().min(1)
});

export function registerWorkflowRoutes(
  app: FastifyInstance,
  adminEvents: AdminEventBus,
  workflowDebugStore: InMemoryWorkflowDebugStore
): void {
  app.post("/workflows/validate", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = validateBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workflow validation payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: WorkflowValidateRequest = {
      format: parsed.data.format,
      source: parsed.data.source
    };
    const result = validateWorkflowSource(payload);

    adminEvents.publish("workflow.validated", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      valid: result.valid,
      ...(result.workflow ? { workflowName: result.workflow.name } : {})
    });

    const response: WorkflowValidateResponse = result;
    return response;
  });

  app.post("/workflows/visualize", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = validateBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workflow visualization payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: WorkflowVisualizeRequest = {
      format: parsed.data.format,
      source: parsed.data.source
    };
    const result = visualizeWorkflowSource(payload);

    adminEvents.publish("workflow.validated", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      valid: result.valid,
      mode: "visualize",
      ...(result.graph ? { nodeCount: result.graph.nodes.length } : {})
    });

    const response: WorkflowVisualizeResponse = result;
    return response;
  });

  app.post("/workflows/dry-run", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = dryRunBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workflow dry-run payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: WorkflowDryRunRequest = {
      format: parsed.data.format,
      source: parsed.data.source,
      ...(parsed.data.mockResults ? { mockResults: parsed.data.mockResults } : {})
    };
    const response: WorkflowDryRunResponse = workflowDebugStore.dryRun(payload);
    return response;
  });

  app.post("/workflows/debug/session", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = debugCreateBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workflow debug session payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: WorkflowDebugCreateSessionRequest = {
      format: parsed.data.format,
      source: parsed.data.source,
      ...(parsed.data.breakpoints ? { breakpoints: parsed.data.breakpoints } : {}),
      ...(parsed.data.mockResults ? { mockResults: parsed.data.mockResults } : {})
    };
    const response: WorkflowDebugCreateSessionResponse = workflowDebugStore.createSession(
      authContext.workspaceId,
      payload
    );

    adminEvents.publish("workflow.debug_event", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      sessionId: response.session.id,
      status: response.session.status
    });

    return reply.code(201).send(response);
  });

  app.post("/workflows/debug/:sessionId/step", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = debugSessionParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workflow debug session id"
      });
    }

    const result = workflowDebugStore.stepSession(authContext.workspaceId, parsed.data.sessionId);
    if (!result) {
      return reply.code(404).send({
        error: "not_found",
        message: "Workflow debug session not found"
      });
    }

    adminEvents.publish("workflow.debug_event", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      sessionId: result.session.id,
      status: result.session.status,
      ...(result.event ? { stepId: result.event.stepId } : {})
    });

    const response: WorkflowDebugStepResponse = result;
    return response;
  });

  app.post("/workflows/debug/:sessionId/abort", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = debugSessionParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workflow debug session id"
      });
    }

    const result = workflowDebugStore.abortSession(authContext.workspaceId, parsed.data.sessionId);
    if (!result) {
      return reply.code(404).send({
        error: "not_found",
        message: "Workflow debug session not found"
      });
    }

    adminEvents.publish("workflow.debug_event", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      sessionId: result.session.id,
      status: result.session.status
    });

    const response: WorkflowDebugAbortResponse = result;
    return response;
  });
}
