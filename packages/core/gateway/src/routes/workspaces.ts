import type {
  AcceptWorkspaceInviteRequest,
  AcceptWorkspaceInviteResponse,
  CreateWorkspaceInviteResponse,
  CreateWorkspaceRequest,
  CreateWorkspaceResponse,
  RemoveWorkspaceMemberResponse,
  UpdateWorkspaceMemberRoleRequest,
  UpdateWorkspaceMemberRoleResponse,
  UpdateWorkspaceAgentConfigRequest,
  UpdateWorkspaceAgentConfigResponse,
  WorkspaceMembersResponse,
  WorkspacesListResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { WorkspaceAccessError } from "../workspaces/store.js";
import type { WorkspaceStore } from "../workspaces/store.js";

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(120)
});

const workspaceParamsSchema = z.object({
  id: z.string().trim().min(1)
});

const createInviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(["owner", "admin", "operator", "viewer"]),
  ttlMinutes: z.coerce.number().int().min(1).max(60 * 24 * 30).optional()
});

const inviteParamsSchema = z.object({
  inviteId: z.string().trim().min(1)
});

const acceptInviteSchema = z.object({
  email: z.string().trim().email()
});

const updateAgentConfigSchema = z.object({
  config: z.record(z.string(), z.unknown())
});

const workspaceMemberParamsSchema = z.object({
  id: z.string().trim().min(1),
  userId: z.string().trim().min(1)
});

const updateWorkspaceMemberRoleSchema = z.object({
  role: z.enum(["owner", "admin", "operator", "viewer"])
});

type AgentConfigPrecondition =
  | { mode: "none" }
  | { mode: "any" }
  | {
      mode: "exact";
      updatedAtMs: number;
    };

function parseAgentConfigPrecondition(ifMatchHeader: string | string[] | undefined): AgentConfigPrecondition | null {
  const raw = Array.isArray(ifMatchHeader) ? ifMatchHeader[0] : ifMatchHeader;
  if (!raw) {
    return {
      mode: "none"
    };
  }

  const value = raw.trim();
  if (value === "*") {
    return {
      mode: "any"
    };
  }

  const exactMatch = value.match(/^(?:W\/)?"(\d+)"$/);
  if (!exactMatch || !exactMatch[1]) {
    return null;
  }

  const updatedAtMs = Number.parseInt(exactMatch[1], 10);
  if (Number.isNaN(updatedAtMs) || updatedAtMs < 0) {
    return null;
  }

  return {
    mode: "exact",
    updatedAtMs
  };
}

function toWorkspaceErrorResponse(error: unknown): {
  statusCode: number;
  body: {
    error: string;
    message: string;
  };
} {
  if (error instanceof WorkspaceAccessError) {
    const normalized = error.message.toLowerCase();
    const statusCode = normalized.includes("not found") ? 404 : 403;
    return {
      statusCode,
      body: {
        error: statusCode === 404 ? "not_found" : "forbidden",
        message: error.message
      }
    };
  }

  return {
    statusCode: 500,
    body: {
      error: "internal_error",
      message: "Unexpected workspace operation failure"
    }
  };
}

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  workspaceStore: WorkspaceStore
): void {
  app.get(
    "/workspaces",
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

      await workspaceStore.ensureWorkspace(authContext.workspaceId, authContext.userId);
      const response: WorkspacesListResponse = {
        workspaces: await workspaceStore.listByUser(authContext.userId)
      };
      return response;
    }
  );

  app.post("/workspaces", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = createWorkspaceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid create workspace payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: CreateWorkspaceRequest = parsed.data;
    const { workspace } = await workspaceStore.createWorkspace({
      name: payload.name,
      ownerUserId: authContext.userId
    });
    const response: CreateWorkspaceResponse = {
      workspace
    };

    return reply.code(201).send(response);
  });

  app.get(
    "/workspaces/:id/members",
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

      const paramsParsed = workspaceParamsSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid workspace id"
        });
      }

      const workspaceId = paramsParsed.data.id;
      const membership = await workspaceStore.getMembership(workspaceId, authContext.userId);
      if (!membership) {
        return reply.code(403).send({
          error: "forbidden",
          message: "You are not a member of this workspace"
        });
      }

      const workspace = await workspaceStore.getWorkspace(workspaceId);
      if (!workspace) {
        return reply.code(404).send({
          error: "not_found",
          message: "Workspace not found"
        });
      }

      const response: WorkspaceMembersResponse = {
        workspace,
        members: await workspaceStore.listMembers(workspaceId)
      };
      return response;
    }
  );

  app.post("/workspaces/:id/invites", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = workspaceParamsSchema.safeParse(request.params);
    const bodyParsed = createInviteSchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workspace invite payload"
      });
    }

    const payload = bodyParsed.data;
    try {
      const invite = await workspaceStore.createInvite({
        workspaceId: paramsParsed.data.id,
        email: payload.email,
        role: payload.role,
        createdByUserId: authContext.userId,
        ...(typeof payload.ttlMinutes === "number" ? { ttlMinutes: payload.ttlMinutes } : {})
      });
      const response: CreateWorkspaceInviteResponse = {
        invite
      };
      return reply.code(201).send(response);
    } catch (error) {
      const mapped = toWorkspaceErrorResponse(error);
      return reply.code(mapped.statusCode).send(mapped.body);
    }
  });

  app.post("/invites/:inviteId/accept", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = inviteParamsSchema.safeParse(request.params);
    const bodyParsed = acceptInviteSchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid invite acceptance payload"
      });
    }

    const payload: AcceptWorkspaceInviteRequest = bodyParsed.data;
    try {
      const accepted = await workspaceStore.acceptInvite({
        inviteId: paramsParsed.data.inviteId,
        userId: authContext.userId,
        email: payload.email
      });
      const response: AcceptWorkspaceInviteResponse = {
        workspace: accepted.workspace,
        membership: accepted.membership
      };
      return response;
    } catch (error) {
      const mapped = toWorkspaceErrorResponse(error);
      return reply.code(mapped.statusCode).send(mapped.body);
    }
  });

  app.get(
    "/workspaces/:id/agent-config",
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

      const paramsParsed = workspaceParamsSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid workspace id"
        });
      }

      const workspaceId = paramsParsed.data.id;
      const membership = await workspaceStore.getMembership(workspaceId, authContext.userId);
      if (!membership) {
        return reply.code(403).send({
          error: "forbidden",
          message: "You are not a member of this workspace"
        });
      }

      const config = await workspaceStore.getSharedAgentConfig(workspaceId);
      reply.header("etag", `"${config.updatedAtMs}"`);
      return {
        workspaceId: config.workspaceId,
        config: config.config,
        updatedAtMs: config.updatedAtMs
      };
    }
  );

  app.put("/workspaces/:id/agent-config", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = workspaceParamsSchema.safeParse(request.params);
    const bodyParsed = updateAgentConfigSchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid shared agent config payload"
      });
    }

    const payload: UpdateWorkspaceAgentConfigRequest = bodyParsed.data;
    const precondition = parseAgentConfigPrecondition(request.headers["if-match"]);
    if (!precondition) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid If-Match header"
      });
    }

    try {
      if (precondition.mode === "any") {
        const current = await workspaceStore.getSharedAgentConfig(paramsParsed.data.id);
        if (current.updatedAtMs === 0) {
          return reply.code(412).send({
            error: "precondition_failed",
            message: "Shared agent config does not exist yet"
          });
        }
      }

      const updated = await workspaceStore.updateSharedAgentConfig(
        paramsParsed.data.id,
        authContext.userId,
        payload.config,
        precondition.mode === "exact" ? precondition.updatedAtMs : undefined
      );
      reply.header("etag", `"${updated.updatedAtMs}"`);
      const response: UpdateWorkspaceAgentConfigResponse = {
        workspaceId: updated.workspaceId,
        config: updated.config,
        updatedAtMs: updated.updatedAtMs
      };
      return response;
    } catch (error) {
      if (error instanceof WorkspaceAccessError && error.message.includes("version mismatch")) {
        return reply.code(412).send({
          error: "precondition_failed",
          message: error.message
        });
      }
      const mapped = toWorkspaceErrorResponse(error);
      return reply.code(mapped.statusCode).send(mapped.body);
    }
  });

  app.patch("/workspaces/:id/members/:userId", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = workspaceMemberParamsSchema.safeParse(request.params);
    const bodyParsed = updateWorkspaceMemberRoleSchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workspace member role payload"
      });
    }

    const payload: UpdateWorkspaceMemberRoleRequest = bodyParsed.data;
    try {
      const membership = await workspaceStore.updateMemberRole({
        workspaceId: paramsParsed.data.id,
        targetUserId: paramsParsed.data.userId,
        role: payload.role,
        updatedByUserId: authContext.userId
      });
      const response: UpdateWorkspaceMemberRoleResponse = {
        membership
      };
      return response;
    } catch (error) {
      const mapped = toWorkspaceErrorResponse(error);
      return reply.code(mapped.statusCode).send(mapped.body);
    }
  });

  app.delete("/workspaces/:id/members/:userId", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = workspaceMemberParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid workspace member params"
      });
    }

    try {
      const removed = await workspaceStore.removeMember({
        workspaceId: paramsParsed.data.id,
        targetUserId: paramsParsed.data.userId,
        removedByUserId: authContext.userId
      });
      const response: RemoveWorkspaceMemberResponse = {
        removed
      };
      return response;
    } catch (error) {
      const mapped = toWorkspaceErrorResponse(error);
      return reply.code(mapped.statusCode).send(mapped.body);
    }
  });
}
