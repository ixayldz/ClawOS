import type { RecoveryReplayResponse, RecoveryStatusResponse } from "@clawos/shared-types";
import type { RecoveryService } from "@clawos/recovery";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";
import type { ExecutionWorkerPool } from "../orchestration/worker-pool.js";

const replayParamsSchema = z.object({
  id: z.string().min(1)
});

export function registerRecoveryRoutes(
  app: FastifyInstance,
  recoveryService: RecoveryService,
  adminEvents: AdminEventBus,
  executionPool: ExecutionWorkerPool
): void {
  app.get(
    "/recovery/status",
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

      const status = await recoveryService.status();
      const workerPoolStatus = executionPool.snapshot();
      const response: RecoveryStatusResponse = {
        pendingWalCount: status.pendingWalCount,
        deadLetterCount: status.deadLetterCount,
        healthy: status.healthy,
        lastHeartbeatAtMs: status.lastHeartbeatAtMs,
        ...(status.lastCheckpointAtMs !== undefined
          ? { lastCheckpointAtMs: status.lastCheckpointAtMs }
          : {}),
        workerPool: workerPoolStatus
      };
      return response;
    }
  );

  app.post("/recovery/replay/:id", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = replayParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid replay id"
      });
    }

    const record = await recoveryService.replayDeadLetter(parsed.data.id);
    if (!record) {
      return reply.code(404).send({
        error: "not_found",
        message: "Dead-letter record not found"
      });
    }

    adminEvents.publish("recovery.status_changed", {
      replayId: record.id,
      replayCount: record.replayCount
    });

    const response: RecoveryReplayResponse = {
      record
    };
    return response;
  });
}
