import type {
  Role,
  SkillManageCreateRequest,
  SkillManageCreateResponse,
  SkillManageDeleteResponse,
  SkillsListResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { MarketplaceGateError } from "../marketplace/store.js";
import type { InMemoryMarketplaceStore } from "../marketplace/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const createSkillBodySchema = z.object({
  slug: z.string().trim().min(1),
  name: z.string().trim().min(1),
  description: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional()
});

const skillIdParamsSchema = z.object({
  skillId: z.string().trim().min(1)
});

const listSkillsQuerySchema = z.object({
  search: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  status: z.enum(["draft", "published", "disabled", "takedown"]).optional(),
  trustScoreMin: z.coerce.number().min(1).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().trim().min(1).optional()
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function mapMarketplaceError(error: unknown) {
  if (error instanceof MarketplaceGateError) {
    return {
      code: error.code === "skill_not_found" ? 404 : 400,
      body: {
        error: error.code,
        message: error.message
      }
    };
  }

  return {
    code: 500,
    body: {
      error: "internal_error",
      message: "Unexpected skill management error"
    }
  };
}

export function registerSkillRoutes(
  app: FastifyInstance,
  marketplaceStore: InMemoryMarketplaceStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/skills",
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
      if (!isAdminRole(authContext.role)) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Admin role required"
        });
      }

      const parsed = listSkillsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid skill list query"
        });
      }

      const response: SkillsListResponse = marketplaceStore.listSkills(authContext.workspaceId, {
        ...(parsed.data.search ? { search: parsed.data.search } : {}),
        ...(parsed.data.category ? { category: parsed.data.category } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(typeof parsed.data.trustScoreMin === "number"
          ? { trustScoreMin: parsed.data.trustScoreMin }
          : {}),
        ...(typeof parsed.data.limit === "number" ? { limit: parsed.data.limit } : {}),
        ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {})
      });
      return response;
    }
  );

  app.post("/skills", async (request, reply) => {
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

    const parsed = createSkillBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid skill create payload"
      });
    }

    const publisher =
      marketplaceStore.getPublisherByUser(authContext.workspaceId, authContext.userId) ??
      marketplaceStore.upsertPublisher(authContext.workspaceId, authContext.userId, {
        displayName: `Admin ${authContext.userId}`
      });

    const payload: SkillManageCreateRequest = {
      slug: parsed.data.slug,
      name: parsed.data.name,
      ...(parsed.data.description ? { description: parsed.data.description } : {}),
      ...(parsed.data.category ? { category: parsed.data.category } : {})
    };
    const skill = marketplaceStore.createSkill(authContext.workspaceId, publisher.id, payload);

    const response: SkillManageCreateResponse = {
      skill
    };
    return reply.code(201).send(response);
  });

  app.delete("/skills/:skillId", async (request, reply) => {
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

    const paramsParsed = skillIdParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid skill id"
      });
    }

    try {
      const deleted = marketplaceStore.takedownSkill(authContext.workspaceId, paramsParsed.data.skillId, {
        reason: "Deleted via skill management API"
      });
      adminEvents.publish("marketplace.skill_takedown", {
        workspaceId: authContext.workspaceId,
        skillId: deleted.skill.id,
        reason: deleted.takedown.reason
      });
      const response: SkillManageDeleteResponse = {
        skill: deleted.skill,
        removed: true
      };
      return response;
    } catch (error) {
      const mapped = mapMarketplaceError(error);
      return reply.code(mapped.code).send(mapped.body);
    }
  });
}
