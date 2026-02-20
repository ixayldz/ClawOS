import type { AgentExecuteResponse, ValidationErrorResponse } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { GatewayExecutionOrchestrator } from "../orchestration/execution.js";
import { ExecutionQueueFullError } from "../orchestration/worker-pool.js";
import type { GatewayRuntime } from "../router.js";
import type { AppConfig } from "../types.js";
import { createTraceId } from "../utils/trace.js";

const executeRequestSchema = z.object({
  channel: z.enum([
    "webchat",
    "slack",
    "whatsapp",
    "telegram",
    "discord",
    "teams",
    "signal",
    "lark",
    "feishu",
    "imessage"
  ]),
  content: z.string().min(1),
  agentId: z.string().min(1).optional(),
  sessionId: z.string().min(1).optional()
});

function toWsUrl(baseUrl: string, traceId: string, token: string): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/api/v1/messages/stream";
  url.searchParams.set("traceId", traceId);
  url.searchParams.set("token", token);
  return url.toString();
}

export function registerAgentRoutes(
  app: FastifyInstance,
  config: AppConfig,
  runtime: GatewayRuntime
): void {
  const orchestrator = new GatewayExecutionOrchestrator(runtime);

  app.post("/agent/execute", async (request, reply) => {
    const parsed = executeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const response: ValidationErrorResponse = {
        error: "Invalid request body",
        issues: parsed.error.issues.map((issue) => {
          const path = issue.path.join(".");
          return path ? `${path}: ${issue.message}` : issue.message;
        })
      };
      return reply.code(400).send(response);
    }

    const authContext = request.authContext;
    if (!authContext?.userId) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const payload = parsed.data;
    const traceId = createTraceId();
    const executionRequest = {
      traceId,
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      role: authContext.role,
      channel: payload.channel,
      content: payload.content,
      ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
      approvalTtlMinutes: config.approvalTtlMinutes,
      action: "agent.execute",
      requestPayload: payload
    } as const;
    let execution: Awaited<ReturnType<typeof orchestrator.execute>>;

    try {
      execution = await runtime.executionPool.submit(traceId, () =>
        orchestrator.execute(executionRequest)
      );
    } catch (error) {
      if (error instanceof ExecutionQueueFullError) {
        app.log.warn(
          {
            traceId,
            userId: authContext.userId,
            channel: payload.channel,
            queueDepth: error.snapshot.queuedJobs,
            maxQueueSize: error.snapshot.maxQueueSize
          },
          "Execution queue is full"
        );
        return reply.code(429).send({
          error: "execution_queue_full",
          message: "Execution queue is full. Please retry shortly."
        });
      }

      throw error;
    }

    if (!execution.ok) {
      return reply.code(execution.statusCode).send(execution.error);
    }

    const streamToken = app.jwt.sign({
      sub: authContext.userId,
      role: authContext.role,
      workspaceId: authContext.workspaceId,
      traceId
    });

    const response: AgentExecuteResponse = {
      traceId,
      status: execution.status,
      policyAction: execution.policyAction,
      sessionId: execution.sessionId,
      ...(execution.approvalId ? { approvalId: execution.approvalId } : {}),
      ...(execution.status === "processing"
        ? { streamUrl: toWsUrl(config.publicUrl, traceId, streamToken) }
        : {}),
      events: execution.events
    };

    return reply.code(202).send(response);
  });
}
