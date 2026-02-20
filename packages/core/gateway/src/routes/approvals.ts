import type {
  ApprovalDecisionRequest,
  ApprovalRecord,
  ApprovalsListResponse,
  ApprovalStatus
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { ApprovalStore } from "../approval/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const listQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "expired"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).optional()
});

const decisionBodySchema = z.object({
  decision: z.enum(["approved", "rejected"])
});

const paramsSchema = z.object({
  id: z.string().min(1)
});

function toPublicApproval(record: ApprovalRecord): ApprovalRecord {
  return {
    id: record.id,
    traceId: record.traceId,
    action: record.action,
    plan: record.plan,
    status: record.status,
    reason: record.reason,
    createdAtMs: record.createdAtMs,
    expiresAtMs: record.expiresAtMs,
    ...(record.decidedAtMs ? { decidedAtMs: record.decidedAtMs } : {}),
    ...(record.decidedBy ? { decidedBy: record.decidedBy } : {})
  };
}

export function registerApprovalRoutes(
  app: FastifyInstance,
  approvalStore: ApprovalStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/approvals",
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

      const parsed = listQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_query",
          message: "Invalid approvals query",
          details: parsed.error.issues.map((issue) => issue.message)
        });
      }

      const status = parsed.data.status as ApprovalStatus | undefined;
      const limit = parsed.data.limit ?? 50;
      const cursor = parsed.data.cursor;
      const base = (await approvalStore.list(authContext.workspaceId, status)).map(toPublicApproval);
      const startIndex = cursor
        ? Math.max(
            0,
            base.findIndex((record) => record.id === cursor) + 1
          )
        : 0;
      const page = base.slice(startIndex, startIndex + limit);
      const hasMore = startIndex + limit < base.length;
      const nextCursor =
        hasMore && page.length > 0 ? (page[page.length - 1] as ApprovalRecord).id : undefined;
      const response: ApprovalsListResponse = {
        approvals: page,
        ...(nextCursor ? { nextCursor } : {})
      };

      return response;
    }
  );

  app.post("/approvals/:id", async (request, reply) => {
    const paramsParsed = paramsSchema.safeParse(request.params);
    const bodyParsed = decisionBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid approval decision payload"
      });
    }

    const approvalId = paramsParsed.data.id;
    const body: ApprovalDecisionRequest = bodyParsed.data;
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const updated = await approvalStore.decide(
      authContext.workspaceId,
      approvalId,
      body.decision,
      authContext.userId
    );
    if (!updated) {
      return reply.code(404).send({
        error: "not_found",
        message: "Approval request not found"
      });
    }

    adminEvents.publish("approval.updated", {
      approvalId: updated.id,
      status: updated.status,
      decidedBy: updated.decidedBy
    });

    return toPublicApproval(updated);
  });
}
