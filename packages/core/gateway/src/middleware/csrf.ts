import type { FastifyInstance } from "fastify";

import type { AppConfig } from "../types.js";
import { getRouteSecurityConfig } from "./route-security.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function getCsrfHeader(header: string | string[] | undefined): string | undefined {
  if (Array.isArray(header)) {
    return header[0];
  }
  return header;
}

export function registerCsrfMiddleware(app: FastifyInstance, config: AppConfig): void {
  app.addHook("preHandler", async (request, reply) => {
    if (SAFE_METHODS.has(request.method)) {
      return;
    }

    const security = getRouteSecurityConfig(request);
    if (security.csrf === false) {
      return;
    }

    const token = getCsrfHeader(request.headers["x-csrf-token"]);
    if (!token || token !== config.csrfSecret) {
      return reply.code(403).send({
        error: "csrf_forbidden",
        message: "Missing or invalid CSRF token"
      });
    }
  });
}

