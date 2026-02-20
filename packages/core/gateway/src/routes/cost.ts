import type { CostSummaryResponse } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";

import type { CostManager } from "../cost/manager.js";

export function registerCostRoutes(app: FastifyInstance, costManager: CostManager): void {
  app.get(
    "/cost/summary",
    {
      config: {
        csrf: false
      }
    },
    async (request, reply) => {
      const authContext = request.authContext;
      if (!authContext) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Missing authentication context"
        });
      }

      const response: CostSummaryResponse = costManager.summarize();
      return response;
    }
  );
}
