import type {
  AuditListResponse,
  AuditRetentionPolicyResponse,
  Role,
  UpdateAuditRetentionPolicyRequest
} from "@clawos/shared-types";
import type { AuditFilter, AuditLogger } from "@clawos/audit";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryAuditRetentionPolicyStore } from "../audit/retention-store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const auditQuerySchema = z.object({
  traceId: z.string().min(1).optional(),
  action: z.string().min(1).optional(),
  status: z.enum(["success", "denied", "error", "timeout", "pending"]).optional(),
  redactionApplied: z.coerce.boolean().optional(),
  fromMs: z.coerce.number().int().min(0).optional(),
  toMs: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  cursor: z.string().min(1).optional()
});

const retentionBodySchema = z
  .object({
    mode: z.enum(["limited", "unlimited"]).optional(),
    retentionDays: z.coerce.number().int().min(1).max(36500).optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one retention field must be provided"
  })
  .refine((value) => value.mode !== "unlimited" || value.retentionDays === undefined, {
    message: "retentionDays cannot be set when mode is unlimited"
  });

type AuditFilterQuery = Omit<z.infer<typeof auditQuerySchema>, "cursor">;

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function resolveRetentionFromMs(
  policy: ReturnType<InMemoryAuditRetentionPolicyStore["getPolicy"]>
): number | undefined {
  if (policy.mode !== "limited" || typeof policy.retentionDays !== "number") {
    return undefined;
  }

  return Date.now() - policy.retentionDays * DAY_MS;
}

function toAuditFilter(
  input: AuditFilterQuery,
  workspaceId: string,
  retentionFromMs?: number
): AuditFilter {
  const requestedFromMs = typeof input.fromMs === "number" ? input.fromMs : undefined;
  const effectiveFromMs =
    typeof requestedFromMs === "number" && typeof retentionFromMs === "number"
      ? Math.max(requestedFromMs, retentionFromMs)
      : requestedFromMs ?? retentionFromMs;

  return {
    workspaceId,
    ...(input.traceId ? { traceId: input.traceId } : {}),
    ...(input.action ? { action: input.action } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(typeof input.redactionApplied === "boolean"
      ? { redactionApplied: input.redactionApplied }
      : {}),
    ...(typeof effectiveFromMs === "number" ? { fromMs: effectiveFromMs } : {}),
    ...(typeof input.toMs === "number" ? { toMs: input.toMs } : {}),
    ...(typeof input.limit === "number" ? { limit: input.limit } : {})
  };
}

export function registerAuditRoutes(
  app: FastifyInstance,
  auditLogger: AuditLogger,
  retentionPolicyStore: InMemoryAuditRetentionPolicyStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/audit",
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

      const parsed = auditQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_query",
          message: "Invalid audit query",
          details: parsed.error.issues.map((issue) => issue.message)
        });
      }

      const filterInput: AuditFilterQuery = {
        ...(parsed.data.traceId ? { traceId: parsed.data.traceId } : {}),
        ...(parsed.data.action ? { action: parsed.data.action } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(typeof parsed.data.redactionApplied === "boolean"
          ? { redactionApplied: parsed.data.redactionApplied }
          : {}),
        ...(typeof parsed.data.fromMs === "number" ? { fromMs: parsed.data.fromMs } : {}),
        ...(typeof parsed.data.toMs === "number" ? { toMs: parsed.data.toMs } : {})
      };
      const retentionPolicy = retentionPolicyStore.getPolicy(authContext.workspaceId);
      const retentionFromMs = resolveRetentionFromMs(retentionPolicy);
      const baseRecords = auditLogger.list(
        toAuditFilter(filterInput, authContext.workspaceId, retentionFromMs)
      );
      const limit = parsed.data.limit ?? 50;
      const cursor = parsed.data.cursor;
      const startIndex = cursor
        ? Math.max(
            0,
            baseRecords.findIndex((record) => record.id === cursor) + 1
          )
        : 0;
      const records = baseRecords.slice(startIndex, startIndex + limit);
      const hasMore = startIndex + limit < baseRecords.length;
      const nextCursor =
        hasMore && records.length > 0 ? records[records.length - 1]?.id : undefined;
      const response: AuditListResponse = {
        records,
        ...(nextCursor ? { nextCursor } : {})
      };
      return response;
    }
  );

  app.get(
    "/audit/export",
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

      const parsed = auditQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_query",
          message: "Invalid audit export query",
          details: parsed.error.issues.map((issue) => issue.message)
        });
      }

      const filterInput: AuditFilterQuery = {
        ...(parsed.data.traceId ? { traceId: parsed.data.traceId } : {}),
        ...(parsed.data.action ? { action: parsed.data.action } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(typeof parsed.data.redactionApplied === "boolean"
          ? { redactionApplied: parsed.data.redactionApplied }
          : {}),
        ...(typeof parsed.data.fromMs === "number" ? { fromMs: parsed.data.fromMs } : {}),
        ...(typeof parsed.data.toMs === "number" ? { toMs: parsed.data.toMs } : {}),
        ...(typeof parsed.data.limit === "number" ? { limit: parsed.data.limit } : {})
      };
      const retentionPolicy = retentionPolicyStore.getPolicy(authContext.workspaceId);
      const retentionFromMs = resolveRetentionFromMs(retentionPolicy);
      const output = auditLogger.exportJsonl(
        toAuditFilter(filterInput, authContext.workspaceId, retentionFromMs)
      );
      return reply
        .header("content-type", "application/x-ndjson; charset=utf-8")
        .header("content-disposition", 'attachment; filename="audit.jsonl"')
        .send(output);
    }
  );

  app.get(
    "/audit/retention",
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

      const response: AuditRetentionPolicyResponse = {
        policy: retentionPolicyStore.getPolicy(authContext.workspaceId)
      };
      return response;
    }
  );

  app.put("/audit/retention", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }
    if (!isAdminRole(authContext.role)) {
      return reply.code(403).send({
        error: "forbidden",
        message: "Admin role required"
      });
    }

    const parsed = retentionBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid audit retention payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: UpdateAuditRetentionPolicyRequest = {
      ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
      ...(typeof parsed.data.retentionDays === "number"
        ? { retentionDays: parsed.data.retentionDays }
        : {})
    };
    const policy = retentionPolicyStore.updatePolicy(
      authContext.workspaceId,
      payload,
      authContext.userId
    );
    adminEvents.publish("audit.retention_updated", {
      workspaceId: authContext.workspaceId,
      mode: policy.mode,
      retentionDays: policy.retentionDays
    });

    const response: AuditRetentionPolicyResponse = {
      policy
    };
    return response;
  });
}
