import type { HealthResponse } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";

import type { AppConfig } from "../types.js";

export function registerHealthRoutes(app: FastifyInstance, config: AppConfig): void {
  app.get(
    "/health",
    {
      config: {
        auth: false,
        csrf: false,
        rateLimit: false
      }
    },
    async () => {
      const response: HealthResponse = {
        status: "ok",
        uptime: Math.floor(process.uptime()),
        version: config.serviceVersion
      };

      return response;
    }
  );
}
