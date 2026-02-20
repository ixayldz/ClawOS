import type {
  Channel,
  CreateSemanticMemoryRequest,
  CreateSemanticMemoryResponse,
  MemoryDeleteResponse,
  MemoryListResponse,
  MemorySessionRecord,
  Role,
  SemanticMemoryRecord,
  SemanticMemorySearchResponse
} from "@clawos/shared-types";
import type { MemoryManager, SemanticMemoryManager } from "@clawos/memory";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const listQuerySchema = z.object({
  userId: z.string().min(1).optional(),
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
  sessionId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional()
});

const deleteQuerySchema = z.object({
  userId: z.string().min(1).optional(),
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
  sessionId: z.string().min(1).optional()
});

const semanticSearchQuerySchema = z.object({
  userId: z.string().min(1).optional(),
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
  query: z.string().min(1),
  topK: z.coerce.number().int().min(1).max(20).optional()
});

const semanticBodySchema = z.object({
  content: z.string().min(1),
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

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function resolveTargetUserId(
  authUserId: string,
  role: Role,
  requestedUserId: string | undefined
): string | null {
  if (!requestedUserId || requestedUserId === authUserId) {
    return authUserId;
  }

  if (!isAdminRole(role)) {
    return null;
  }

  return requestedUserId;
}

function toSessionRecord(snapshot: {
  workspaceId: string;
  userId: string;
  sessionId: string;
  channel: Channel;
  summary: string | null;
  entries: Array<{
    id: string;
    role: "user" | "assistant" | "system";
    content: string;
    createdAtMs: number;
  }>;
  updatedAtMs: number;
}): MemorySessionRecord {
  return {
    workspaceId: snapshot.workspaceId,
    userId: snapshot.userId,
    sessionId: snapshot.sessionId,
    channel: snapshot.channel,
    ...(snapshot.summary ? { summary: snapshot.summary } : {}),
    entries: snapshot.entries.map((entry) => ({
      id: entry.id,
      role: entry.role,
      content: entry.content,
      createdAtMs: entry.createdAtMs
    })),
    updatedAtMs: snapshot.updatedAtMs
  };
}

function toSemanticRecord(snapshot: {
  id: string;
  workspaceId: string;
  userId: string;
  channel?: Channel;
  content: string;
  metadata?: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
  score?: number;
}): SemanticMemoryRecord {
  return {
    id: snapshot.id,
    workspaceId: snapshot.workspaceId,
    userId: snapshot.userId,
    ...(snapshot.channel ? { channel: snapshot.channel } : {}),
    content: snapshot.content,
    ...(snapshot.metadata ? { metadata: snapshot.metadata } : {}),
    createdAtMs: snapshot.createdAtMs,
    updatedAtMs: snapshot.updatedAtMs,
    ...(typeof snapshot.score === "number" ? { score: snapshot.score } : {})
  };
}

export function registerMemoryRoutes(
  app: FastifyInstance,
  memoryManager: MemoryManager,
  semanticMemoryManager: SemanticMemoryManager
): void {
  app.get(
    "/memory",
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
          error: "invalid_request",
          message: "Invalid memory query parameters"
        });
      }

      const targetUserId = resolveTargetUserId(
        authContext.userId,
        authContext.role,
        parsed.data.userId
      );
      if (!targetUserId) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Admin role required to access another user's memory"
        });
      }

      const sessions = await memoryManager.listByUser({
        workspaceId: authContext.workspaceId,
        userId: targetUserId,
        ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
        ...(parsed.data.sessionId ? { sessionId: parsed.data.sessionId } : {}),
        ...(parsed.data.limit ? { limit: parsed.data.limit } : {})
      });

      const response: MemoryListResponse = {
        sessions: sessions.map((session) => toSessionRecord(session))
      };
      return response;
    }
  );

  app.delete("/memory", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = deleteQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid memory delete query parameters"
      });
    }

    const targetUserId = resolveTargetUserId(
      authContext.userId,
      authContext.role,
      parsed.data.userId
    );
    if (!targetUserId) {
      return reply.code(403).send({
        error: "forbidden",
        message: "Admin role required to delete another user's memory"
      });
    }

    const deletedSessions = await memoryManager.delete({
      workspaceId: authContext.workspaceId,
      userId: targetUserId,
      ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
      ...(parsed.data.sessionId ? { sessionId: parsed.data.sessionId } : {})
    });

    const response: MemoryDeleteResponse = {
      deletedSessions
    };
    return response;
  });

  app.post("/memory/semantic", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = semanticBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid semantic memory payload"
      });
    }

    const payload: CreateSemanticMemoryRequest = {
      content: parsed.data.content,
      ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
      ...(parsed.data.metadata ? { metadata: parsed.data.metadata } : {})
    };
    const memory = await semanticMemoryManager.remember({
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      content: payload.content,
      ...(payload.channel ? { channel: payload.channel } : {}),
      ...(payload.metadata ? { metadata: payload.metadata } : {})
    });

    const response: CreateSemanticMemoryResponse = {
      memory: toSemanticRecord(memory)
    };
    return reply.code(201).send(response);
  });

  app.get(
    "/memory/semantic/search",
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

      const parsed = semanticSearchQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid semantic search parameters"
        });
      }

      const targetUserId = resolveTargetUserId(
        authContext.userId,
        authContext.role,
        parsed.data.userId
      );
      if (!targetUserId) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Admin role required to access another user's semantic memory"
        });
      }

      const rag = await semanticMemoryManager.buildRagContext({
        workspaceId: authContext.workspaceId,
        userId: targetUserId,
        query: parsed.data.query,
        ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
        ...(parsed.data.topK ? { topK: parsed.data.topK } : {})
      });

      const response: SemanticMemorySearchResponse = {
        query: parsed.data.query,
        ragContext: rag.context,
        memories: rag.matches.map((match) => toSemanticRecord(match))
      };
      return response;
    }
  );
}
