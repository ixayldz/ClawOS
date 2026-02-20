import type {
  GraphIngestRequest,
  GraphIngestResponse,
  GraphSearchResponse,
  GraphSubgraphResponse,
  Role
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryGraphMemoryStore } from "../graph-memory/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const ingestBodySchema = z.object({
  content: z.string().trim().min(1),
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
  metadata: z.record(z.string(), z.unknown()).optional()
});

const searchQuerySchema = z.object({
  query: z.string().trim().min(1),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

const subgraphParamsSchema = z.object({
  entityId: z.string().trim().min(1)
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerGraphMemoryRoutes(
  app: FastifyInstance,
  graphMemoryStore: InMemoryGraphMemoryStore,
  adminEvents: AdminEventBus
): void {
  app.post("/memory/graph/ingest", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = ingestBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid graph memory payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: GraphIngestRequest = {
      content: parsed.data.content,
      ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
      ...(parsed.data.metadata ? { metadata: parsed.data.metadata } : {})
    };
    const result = graphMemoryStore.ingest({
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      content: payload.content,
      ...(payload.channel ? { channel: payload.channel } : {}),
      ...(payload.metadata ? { metadata: payload.metadata } : {})
    });

    adminEvents.publish("graph.memory_ingested", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      entityCount: result.entities.length,
      relationCount: result.relations.length
    });

    const response: GraphIngestResponse = {
      entities: result.entities,
      relations: result.relations
    };
    return reply.code(201).send(response);
  });

  app.get(
    "/memory/graph/search",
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

      const parsed = searchQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid graph search query"
        });
      }

      const result = graphMemoryStore.search({
        workspaceId: authContext.workspaceId,
        query: parsed.data.query,
        ...(parsed.data.limit ? { limit: parsed.data.limit } : {})
      });

      const response: GraphSearchResponse = {
        query: parsed.data.query,
        entities: result.entities,
        relations: result.relations
      };
      return response;
    }
  );

  app.get(
    "/memory/graph/subgraph/:entityId",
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

      const parsed = subgraphParamsSchema.safeParse(request.params);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid graph subgraph request"
        });
      }

      const result = graphMemoryStore.subgraph({
        workspaceId: authContext.workspaceId,
        entityId: parsed.data.entityId
      });
      if (!result.entity) {
        return reply.code(404).send({
          error: "not_found",
          message: "Graph entity not found"
        });
      }

      if (!isAdminRole(authContext.role) && result.entity.metadata?.userId !== authContext.userId) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Admin role required to access other users' graph entities"
        });
      }

      const response: GraphSubgraphResponse = {
        entity: result.entity,
        relatedEntities: result.relatedEntities,
        relations: result.relations
      };
      return response;
    }
  );
}
