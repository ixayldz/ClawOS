import type { Role } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";
import type { GatewayRuntime } from "../router.js";

const streamQuerySchema = z.object({
  token: z.string().min(1)
});

interface JwtPayload {
  sub?: string;
  role?: Role;
}

function isAdminRole(role: Role | undefined): boolean {
  return role === "owner" || role === "admin";
}

function tryVerifyToken(app: FastifyInstance, token: string): JwtPayload | null {
  try {
    return app.jwt.verify<JwtPayload>(token);
  } catch {
    return null;
  }
}

function sendSocketEvent(
  socket: { send: (payload: string) => void },
  event: string,
  payload?: Record<string, unknown>
): void {
  socket.send(
    JSON.stringify({
      event,
      ...(payload ? payload : {})
    })
  );
}

export function registerAdminStreamRoute(
  app: FastifyInstance,
  runtime: Pick<GatewayRuntime, "wsOriginValidator">,
  adminEvents: AdminEventBus
): void {
  app.route({
    method: "GET",
    url: "/admin/stream",
    config: {
      auth: false,
      csrf: false
    },
    preValidation: async (request, reply) => {
      const allowedOrigin = runtime.wsOriginValidator.isAllowed(request.headers.origin);
      if (!allowedOrigin) {
        return reply.code(403).send({
          error: "ws_origin_forbidden",
          message: "Origin is not allowed for websocket stream"
        });
      }

      const parsed = streamQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Missing token query parameter"
        });
      }

      const claims = tryVerifyToken(app, parsed.data.token);
      if (!claims?.sub || !isAdminRole(claims.role)) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid token for admin stream"
        });
      }
    },
    handler: async (_request, reply) => {
      return reply.code(426).send({
        error: "upgrade_required",
        message: "Use websocket upgrade for admin stream endpoint"
      });
    },
    wsHandler: (socket, request) => {
      const allowedOrigin = runtime.wsOriginValidator.isAllowed(request.headers.origin);
      if (!allowedOrigin) {
        sendSocketEvent(socket, "error", { reason: "ws_origin_forbidden" });
        socket.close();
        return;
      }

      const parsed = streamQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        sendSocketEvent(socket, "error", { reason: "missing_token" });
        socket.close();
        return;
      }

      const claims = tryVerifyToken(app, parsed.data.token);
      if (!claims?.sub || !isAdminRole(claims.role)) {
        sendSocketEvent(socket, "error", { reason: "unauthorized" });
        socket.close();
        return;
      }

      sendSocketEvent(socket, "connected", {
        userId: claims.sub
      });

      const unsubscribe = adminEvents.subscribe((event) => {
        socket.send(JSON.stringify(event));
      });

      const heartbeat = setInterval(() => {
        sendSocketEvent(socket, "heartbeat", { timestamp: Date.now() });
      }, 15_000);

      socket.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
    }
  });
}
