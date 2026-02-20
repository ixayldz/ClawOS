import type {
  DeleteDlpRuleResponse,
  DlpRulesResponse,
  Role,
  UpsertDlpRuleRequest,
  UpsertDlpRuleResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";
import type { InMemoryDlpRuleStore } from "../security/dlp/store.js";

function isValidRegexPattern(pattern: string): boolean {
  try {
    new RegExp(pattern, "u");
    return true;
  } catch {
    return false;
  }
}

const upsertBodySchema = z.object({
  name: z.string().trim().min(1),
  enabled: z.boolean().optional(),
  priority: z.coerce.number().int().min(0).max(10_000).optional(),
  action: z.enum(["allow", "mask", "deny"]),
  pattern: z
    .string()
    .trim()
    .min(1)
    .refine((value) => isValidRegexPattern(value), {
      message: "pattern must be a valid regex expression"
    }),
  replaceWith: z.string().trim().min(1).optional()
});

const paramsSchema = z.object({
  ruleId: z.string().trim().min(1)
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function toUpsertPayload(input: z.infer<typeof upsertBodySchema>): UpsertDlpRuleRequest {
  return {
    name: input.name,
    action: input.action,
    pattern: input.pattern,
    ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
    ...(typeof input.priority === "number" ? { priority: input.priority } : {}),
    ...(input.replaceWith ? { replaceWith: input.replaceWith } : {})
  };
}

export function registerSecurityDlpRoutes(
  app: FastifyInstance,
  dlpRuleStore: InMemoryDlpRuleStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/security/dlp/rules",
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

      const response: DlpRulesResponse = {
        rules: dlpRuleStore.list(authContext.workspaceId)
      };
      return response;
    }
  );

  app.post("/security/dlp/rules", async (request, reply) => {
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

    const parsed = upsertBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid DLP rule payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload = toUpsertPayload(parsed.data);
    const rule = dlpRuleStore.upsert(authContext.workspaceId, payload);
    adminEvents.publish("security.dlp_updated", {
      action: "created",
      workspaceId: authContext.workspaceId,
      ruleId: rule.id
    });

    const response: UpsertDlpRuleResponse = {
      rule
    };
    return reply.code(201).send(response);
  });

  app.put("/security/dlp/rules/:ruleId", async (request, reply) => {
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

    const paramsParsed = paramsSchema.safeParse(request.params);
    const bodyParsed = upsertBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid DLP rule payload"
      });
    }

    const payload = toUpsertPayload(bodyParsed.data);
    const rule = dlpRuleStore.upsert(authContext.workspaceId, payload, paramsParsed.data.ruleId);
    adminEvents.publish("security.dlp_updated", {
      action: "updated",
      workspaceId: authContext.workspaceId,
      ruleId: rule.id
    });

    const response: UpsertDlpRuleResponse = {
      rule
    };
    return response;
  });

  app.delete("/security/dlp/rules/:ruleId", async (request, reply) => {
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

    const paramsParsed = paramsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid DLP rule id"
      });
    }

    const response: DeleteDlpRuleResponse = dlpRuleStore.remove(
      authContext.workspaceId,
      paramsParsed.data.ruleId
    );
    adminEvents.publish("security.dlp_updated", {
      action: "deleted",
      workspaceId: authContext.workspaceId,
      ruleId: paramsParsed.data.ruleId
    });

    return response;
  });
}
