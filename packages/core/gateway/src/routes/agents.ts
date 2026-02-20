import type {
  AgentsListResponse,
  CreateAgentRequest,
  CreateAgentResponse,
  UpdateAgentRequest,
  UpdateAgentResponse,
  Role
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AgentStore } from "../agents/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const createAgentSchema = z.object({
  name: z.string().trim().min(1),
  model: z.string().trim().min(1),
  status: z.enum(["active", "paused", "error"]).optional(),
  config: z.record(z.string(), z.unknown()).optional()
});

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).optional()
});

const updateAgentSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    model: z.string().trim().min(1).optional(),
    status: z.enum(["active", "paused", "error"]).optional(),
    config: z.record(z.string(), z.unknown()).optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one agent field must be provided"
  });

const deleteParamsSchema = z.object({
  id: z.string().min(1)
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerAgentManagementRoutes(
  app: FastifyInstance,
  agentStore: AgentStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/agents",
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
          message: "Invalid agents query",
          details: parsed.error.issues.map((issue) => issue.message)
        });
      }

      const query = {
        ...(typeof parsed.data.limit === "number"
          ? { limit: parsed.data.limit }
          : {}),
        ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {})
      };

      const { agents, nextCursor } = await agentStore.list(authContext.workspaceId, query);
      const response: AgentsListResponse = {
        agents,
        ...(nextCursor ? { nextCursor } : {})
      };
      return response;
    }
  );

  app.post("/agents", async (request, reply) => {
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

    const parsed = createAgentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid create agent payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const input: CreateAgentRequest = {
      name: parsed.data.name,
      model: parsed.data.model,
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.config ? { config: parsed.data.config } : {})
    };
    const agent = await agentStore.create(authContext.workspaceId, input);
    adminEvents.publish("agent.created", {
      agentId: agent.id,
      name: agent.name,
      model: agent.model,
      status: agent.status
    });

    const response: CreateAgentResponse = {
      agent
    };
    return reply.code(201).send(response);
  });

  app.patch("/agents/:id", async (request, reply) => {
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

    const paramsParsed = deleteParamsSchema.safeParse(request.params);
    const bodyParsed = updateAgentSchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid update agent payload",
        details: !bodyParsed.success
          ? bodyParsed.error.issues.map((issue) => issue.message)
          : undefined
      });
    }

    const input: UpdateAgentRequest = {
      ...(bodyParsed.data.name !== undefined ? { name: bodyParsed.data.name } : {}),
      ...(bodyParsed.data.model !== undefined ? { model: bodyParsed.data.model } : {}),
      ...(bodyParsed.data.status !== undefined ? { status: bodyParsed.data.status } : {}),
      ...(bodyParsed.data.config !== undefined ? { config: bodyParsed.data.config } : {})
    };
    const updated = await agentStore.update(authContext.workspaceId, paramsParsed.data.id, input);
    if (!updated) {
      return reply.code(404).send({
        error: "not_found",
        message: "Agent not found"
      });
    }

    adminEvents.publish("agent.updated", {
      agentId: updated.id,
      name: updated.name,
      model: updated.model,
      status: updated.status
    });

    const response: UpdateAgentResponse = {
      agent: updated
    };
    return response;
  });

  app.delete("/agents/:id", async (request, reply) => {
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

    const parsed = deleteParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid agent id"
      });
    }

    const existing = await agentStore.get(authContext.workspaceId, parsed.data.id);
    if (!existing) {
      return reply.code(404).send({
        error: "not_found",
        message: "Agent not found"
      });
    }

    await agentStore.delete(authContext.workspaceId, parsed.data.id);
    adminEvents.publish("agent.deleted", {
      agentId: existing.id,
      name: existing.name
    });
    return reply.code(204).send();
  });
}
