import type {
  DeletePolicyRuleResponse,
  PolicyRulesResponse,
  Role,
  UpsertPolicyRuleRequest,
  UpsertPolicyRuleResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";
import type { PolicyRuleStore } from "../policy/store.js";

const upsertBodySchema = z.object({
  name: z.string().trim().min(1),
  enabled: z.boolean().optional(),
  priority: z.coerce.number().int().min(0).max(10_000).optional(),
  action: z.enum(["deny", "require_approval"]),
  reason: z.string().trim().min(1),
  match: z
    .object({
      toolNameContains: z.string().trim().min(1).optional(),
      contentPattern: z.string().trim().min(1).optional(),
      channel: z
        .enum([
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
        ])
        .optional(),
      role: z.enum(["owner", "admin", "operator", "viewer"]).optional(),
      dataClass: z.enum(["public", "internal", "confidential", "pii"]).optional(),
      outsideBusinessHours: z.boolean().optional()
    })
    .optional()
});

const paramsSchema = z.object({
  ruleId: z.string().trim().min(1)
});

type UpsertBody = z.infer<typeof upsertBodySchema>;

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function toUpsertPolicyPayload(input: UpsertBody): UpsertPolicyRuleRequest {
  const match = {
    ...(input.match?.toolNameContains ? { toolNameContains: input.match.toolNameContains } : {}),
    ...(input.match?.contentPattern ? { contentPattern: input.match.contentPattern } : {}),
    ...(input.match?.channel ? { channel: input.match.channel } : {}),
    ...(input.match?.role ? { role: input.match.role } : {}),
    ...(input.match?.dataClass ? { dataClass: input.match.dataClass } : {}),
    ...(typeof input.match?.outsideBusinessHours === "boolean"
      ? { outsideBusinessHours: input.match.outsideBusinessHours }
      : {})
  };

  return {
    name: input.name,
    action: input.action,
    reason: input.reason,
    ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
    ...(typeof input.priority === "number" ? { priority: input.priority } : {}),
    ...(Object.keys(match).length > 0 ? { match } : {})
  };
}

export function registerPolicyRoutes(
  app: FastifyInstance,
  policyRuleStore: PolicyRuleStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/policy/rules",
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

      const response: PolicyRulesResponse = {
        rules: await policyRuleStore.list()
      };
      return response;
    }
  );

  app.post("/policy/rules", async (request, reply) => {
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
        message: "Invalid policy rule payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: UpsertPolicyRuleRequest = toUpsertPolicyPayload(parsed.data);
    const rule = await policyRuleStore.upsert(payload);
    adminEvents.publish("policy.updated", {
      action: "created",
      ruleId: rule.id
    });

    const response: UpsertPolicyRuleResponse = {
      rule
    };
    return reply.code(201).send(response);
  });

  app.put("/policy/rules/:ruleId", async (request, reply) => {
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
        message: "Invalid policy rule payload"
      });
    }

    const payload: UpsertPolicyRuleRequest = toUpsertPolicyPayload(bodyParsed.data);
    const rule = await policyRuleStore.upsert(payload, paramsParsed.data.ruleId);
    adminEvents.publish("policy.updated", {
      action: "updated",
      ruleId: rule.id
    });

    const response: UpsertPolicyRuleResponse = {
      rule
    };
    return response;
  });

  app.delete("/policy/rules/:ruleId", async (request, reply) => {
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
        message: "Invalid policy rule id"
      });
    }

    const removed = await policyRuleStore.remove(paramsParsed.data.ruleId);
    adminEvents.publish("policy.updated", {
      action: "deleted",
      ruleId: paramsParsed.data.ruleId
    });

    const response: DeletePolicyRuleResponse = {
      removed
    };
    return response;
  });
}
