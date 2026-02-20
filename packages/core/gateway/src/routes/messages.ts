import type { MessageAcceptedResponse, Role, ValidationErrorResponse } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { GatewayExecutionOrchestrator } from "../orchestration/execution.js";
import { ExecutionQueueFullError } from "../orchestration/worker-pool.js";
import type { GatewayRuntime } from "../router.js";
import type { ExecutionStreamEvent } from "../realtime/execution-stream-bus.js";
import type { AppConfig } from "../types.js";
import { createTraceId } from "../utils/trace.js";

const messageRequestSchema = z.object({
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

interface JwtPayload {
  sub?: string;
  role?: Role;
  workspaceId?: string;
  traceId?: string;
}

function toWsUrl(baseUrl: string, traceId: string, token: string): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/api/v1/messages/stream";
  url.searchParams.set("traceId", traceId);
  url.searchParams.set("token", token);
  return url.toString();
}

function toSseChunk(event: string, payload: Record<string, unknown>): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function emitStreamEvent(socket: { readyState?: number; send: (payload: string) => void }, event: unknown): void {
  if (typeof socket.readyState === "number" && socket.readyState !== 1) {
    return;
  }

  socket.send(JSON.stringify(event));
}

function emitWsExecutionEvent(
  socket: { readyState?: number; send: (payload: string) => void },
  traceId: string,
  streamEvent: ExecutionStreamEvent
): void {
  emitStreamEvent(socket, {
    event: "execution",
    traceId,
    data: streamEvent
  });
}

const streamQuerySchema = z.object({
  traceId: z.string().min(1),
  token: z.string().min(1)
});

function tryVerifyToken(app: FastifyInstance, token: string): JwtPayload | null {
  try {
    return app.jwt.verify<JwtPayload>(token);
  } catch {
    return null;
  }
}

function isTraceBoundTokenValid(claims: JwtPayload, traceId: string): boolean {
  if (!claims.sub) {
    return false;
  }

  if (claims.traceId && claims.traceId !== traceId) {
    return false;
  }

  return true;
}

type VerifiedStreamClaims = JwtPayload & { sub: string };

function tryVerifyTraceBoundToken(
  app: FastifyInstance,
  token: string,
  traceId: string
): VerifiedStreamClaims | null {
  const claims = tryVerifyToken(app, token);
  if (!claims || !isTraceBoundTokenValid(claims, traceId) || !claims.sub) {
    return null;
  }

  return claims as VerifiedStreamClaims;
}

export function registerMessageRoutes(
  app: FastifyInstance,
  config: AppConfig,
  runtime: GatewayRuntime
): void {
  const orchestrator = new GatewayExecutionOrchestrator(runtime);

  app.post("/messages", async (request, reply) => {
    const parsed = messageRequestSchema.safeParse(request.body);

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

    const message = parsed.data;
    const authContext = request.authContext;
    if (!authContext?.userId) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const traceId = createTraceId();
    const executionRequest = {
      traceId,
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      role: authContext.role,
      channel: message.channel,
      content: message.content,
      ...(message.sessionId ? { sessionId: message.sessionId } : {}),
      approvalTtlMinutes: config.approvalTtlMinutes,
      action: "messages.execute",
      requestPayload: message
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
            channel: message.channel,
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
      app.log.warn(
        {
          traceId,
          userId: authContext.userId,
          channel: message.channel,
          statusCode: execution.statusCode
        },
        "Message request rejected"
      );
      return reply.code(execution.statusCode).send(execution.error);
    }

    const streamToken = app.jwt.sign({
      sub: authContext.userId,
      role: authContext.role,
      workspaceId: authContext.workspaceId,
      traceId
    });

    const response: MessageAcceptedResponse = {
      traceId,
      status: execution.status,
      policyAction: execution.policyAction,
      sessionId: execution.sessionId,
      ...(execution.approvalId ? { approvalId: execution.approvalId } : {}),
      ...(execution.status === "processing"
        ? { streamUrl: toWsUrl(config.publicUrl, traceId, streamToken) }
        : {})
    };

    if (execution.status === "pending_approval") {
      app.log.info(
        {
          traceId,
          userId: authContext.userId,
          channel: message.channel,
          sessionId: execution.sessionId,
          approvalId: execution.approvalId
        },
        "Message requires approval"
      );
    } else {
      app.log.debug(
        {
          traceId,
          userId: authContext.userId,
          channel: message.channel,
          sessionId: execution.sessionId
        },
        "Message accepted"
      );
    }

    return reply.code(202).send(response);
  });

  app.route(
    {
      method: "GET",
      url: "/messages/stream",
      config: {
        auth: false,
        csrf: false
      },
      preValidation: async (request, reply) => {
        const allowed = runtime.wsOriginValidator.isAllowed(request.headers.origin);
        if (!allowed) {
          return reply.code(403).send({
            error: "ws_origin_forbidden",
            message: "Origin is not allowed for websocket stream"
          });
        }

        const parsed = streamQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply.code(400).send({
            error: "invalid_request",
            message: "Missing stream token or trace id"
          });
        }

        const claims = tryVerifyTraceBoundToken(app, parsed.data.token, parsed.data.traceId);
        if (!claims) {
          return reply.code(401).send({
            error: "unauthorized",
            message: "Invalid stream token"
          });
        }
      },
      handler: async (_request, reply) => {
        return reply.code(426).send({
          error: "upgrade_required",
          message: "Use websocket upgrade for stream endpoint"
        });
      },
      wsHandler: (socket, request) => {
        const allowed = runtime.wsOriginValidator.isAllowed(request.headers.origin);
        if (!allowed) {
          emitStreamEvent(socket, {
            event: "error",
            reason: "ws_origin_forbidden"
          });
          socket.close();
          return;
        }

        const parsed = streamQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          emitStreamEvent(socket, {
            event: "error",
            reason: "Invalid traceId query"
          });
          socket.close();
          return;
        }

        const claims = tryVerifyTraceBoundToken(app, parsed.data.token, parsed.data.traceId);
        if (!claims) {
          emitStreamEvent(socket, {
            event: "error",
            reason: "unauthorized"
          });
          socket.close();
          return;
        }

        const { traceId } = parsed.data;
        emitStreamEvent(socket, {
          event: "connected",
          traceId,
          userId: claims.sub
        });

        const replayToSocket = () => {
          const replay = runtime.executionStreams.replay(traceId);
          for (const streamEvent of replay) {
            emitWsExecutionEvent(socket, traceId, streamEvent);
          }
        };
        setImmediate(replayToSocket);

        const unsubscribe = runtime.executionStreams.subscribe(traceId, (streamEvent) => {
          emitWsExecutionEvent(socket, traceId, streamEvent);
        });

        const heartbeat = setInterval(() => {
          emitStreamEvent(socket, {
            event: "heartbeat",
            traceId,
            timestamp: Date.now()
          });
        }, 15000);

        socket.on("message", (raw: Buffer) => {
          try {
            const parsedMessage = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
            if (parsedMessage.action === "replay" || parsedMessage.type === "replay") {
              replayToSocket();
            }
          } catch {
            emitStreamEvent(socket, {
              event: "error",
              reason: "invalid_message"
            });
          }
        });

        socket.on("close", () => {
          clearInterval(heartbeat);
          unsubscribe();
        });
      }
    }
  );

  app.route({
    method: "GET",
    url: "/messages/stream/sse",
    config: {
      auth: false,
      csrf: false
    },
    preValidation: async (request, reply) => {
      const allowed = runtime.wsOriginValidator.isAllowed(request.headers.origin);
      if (!allowed) {
        return reply.code(403).send({
          error: "ws_origin_forbidden",
          message: "Origin is not allowed for websocket stream"
        });
      }

      const parsed = streamQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Missing stream token or trace id"
        });
      }

      const claims = tryVerifyTraceBoundToken(app, parsed.data.token, parsed.data.traceId);
      if (!claims) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid stream token"
        });
      }
    },
    handler: async (request, reply) => {
      const parsed = streamQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Missing stream token or trace id"
        });
      }

      const claims = tryVerifyTraceBoundToken(app, parsed.data.token, parsed.data.traceId);
      if (!claims) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid stream token"
        });
      }

      const { traceId } = parsed.data;
      reply.hijack();
      reply.raw.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no"
      });
      reply.raw.write("retry: 3000\n\n");
      reply.raw.write(
        toSseChunk("connected", {
          traceId,
          userId: claims.sub
        })
      );

      const replay = runtime.executionStreams.replay(traceId);
      for (const streamEvent of replay) {
        reply.raw.write(
          toSseChunk("execution", {
            traceId,
            data: streamEvent
          })
        );
      }

      const unsubscribe = runtime.executionStreams.subscribe(traceId, (streamEvent) => {
        reply.raw.write(
          toSseChunk("execution", {
            traceId,
            data: streamEvent
          })
        );
      });

      const heartbeat = setInterval(() => {
        reply.raw.write(
          toSseChunk("heartbeat", {
            traceId,
            timestamp: Date.now()
          })
        );
      }, 15000);

      const cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };

      request.raw.on("close", cleanup);
    }
  });
}
