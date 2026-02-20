import type {
  CreateScimTokenRequest,
  Role,
  ScimGroupsResponse,
  ScimTokensResponse,
  ScimUsersResponse,
  UpsertScimGroupRoleMappingRequest
} from "@clawos/shared-types";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import type { InMemoryScimStore } from "../identity/scim/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const createTokenSchema = z.object({
  name: z.string().trim().min(1),
  ttlDays: z.coerce.number().int().min(1).max(3650).optional()
});

const tokenParamsSchema = z.object({
  tokenId: z.string().trim().min(1)
});

const mappingSchema = z.object({
  externalGroup: z.string().trim().min(1),
  role: z.enum(["owner", "admin", "operator", "viewer"]),
  workspaceId: z.string().trim().min(1).optional()
});

const scimUserParamsSchema = z.object({
  userId: z.string().trim().min(1)
});

const scimUserBodySchema = z.object({
  userName: z.string().trim().min(1),
  displayName: z.string().trim().min(1).optional(),
  active: z.boolean().optional(),
  role: z.enum(["owner", "admin", "operator", "viewer"]).optional(),
  emails: z.array(z.string().trim().email()).optional(),
  externalId: z.string().trim().min(1).optional(),
  groups: z.array(z.string().trim().min(1)).optional()
});

const scimGroupParamsSchema = z.object({
  groupId: z.string().trim().min(1)
});

const scimGroupBodySchema = z.object({
  displayName: z.string().trim().min(1),
  externalId: z.string().trim().min(1).optional(),
  memberUserIds: z.array(z.string().trim().min(1)).optional()
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function getBearerToken(authorizationHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(authorizationHeader) ? authorizationHeader[0] : authorizationHeader;
  if (!raw) {
    return null;
  }

  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function requireScimBearer(
  request: FastifyRequest,
  reply: FastifyReply,
  scimStore: InMemoryScimStore
): { workspaceId: string } | null {
  const bearer = getBearerToken(request.headers.authorization);
  if (!bearer) {
    reply.code(401).send({
      error: "unauthorized",
      message: "Missing SCIM bearer token"
    });
    return null;
  }

  const verified = scimStore.verifyBearerToken(bearer);
  if (!verified) {
    reply.code(401).send({
      error: "unauthorized",
      message: "Invalid SCIM bearer token"
    });
    return null;
  }

  return {
    workspaceId: verified.workspaceId
  };
}

export function registerIdentityScimRoutes(
  app: FastifyInstance,
  scimStore: InMemoryScimStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/identity/scim/tokens",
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

      const response: ScimTokensResponse = {
        tokens: scimStore.listTokens(authContext.workspaceId)
      };
      return response;
    }
  );

  app.post("/identity/scim/tokens", async (request, reply) => {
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

    const parsed = createTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid SCIM token payload"
      });
    }

    const payload: CreateScimTokenRequest = {
      name: parsed.data.name,
      ...(typeof parsed.data.ttlDays === "number" ? { ttlDays: parsed.data.ttlDays } : {})
    };
    const created = scimStore.createToken(authContext.workspaceId, payload);
    return reply.code(201).send(created);
  });

  app.delete("/identity/scim/tokens/:tokenId", async (request, reply) => {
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

    const params = tokenParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid token id"
      });
    }

    const revoked = scimStore.revokeToken(authContext.workspaceId, params.data.tokenId);
    return {
      revoked
    };
  });

  app.get(
    "/identity/scim/mappings",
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

      return {
        mappings: scimStore.listMappings(authContext.workspaceId)
      };
    }
  );

  app.put("/identity/scim/mappings", async (request, reply) => {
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

    const parsed = mappingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid SCIM mapping payload"
      });
    }

    const payload: UpsertScimGroupRoleMappingRequest = {
      externalGroup: parsed.data.externalGroup,
      workspaceId: parsed.data.workspaceId ?? authContext.workspaceId,
      role: parsed.data.role
    };
    const mapping = scimStore.upsertMapping(authContext.workspaceId, payload);
    return {
      mapping
    };
  });

  app.get(
    "/identity/scim/users",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const scoped = requireScimBearer(request, reply, scimStore);
      if (!scoped) {
        return;
      }

      const response: ScimUsersResponse = {
        users: scimStore.listUsers(scoped.workspaceId)
      };
      return response;
    }
  );

  app.put(
    "/identity/scim/users/:userId",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const scoped = requireScimBearer(request, reply, scimStore);
      if (!scoped) {
        return;
      }

      const paramsParsed = scimUserParamsSchema.safeParse(request.params);
      const bodyParsed = scimUserBodySchema.safeParse(request.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid SCIM user payload"
        });
      }

      const user = scimStore.upsertUser(scoped.workspaceId, {
        id: paramsParsed.data.userId,
        userName: bodyParsed.data.userName,
        ...(bodyParsed.data.displayName ? { displayName: bodyParsed.data.displayName } : {}),
        ...(typeof bodyParsed.data.active === "boolean" ? { active: bodyParsed.data.active } : {}),
        ...(bodyParsed.data.role ? { role: bodyParsed.data.role } : {}),
        ...(bodyParsed.data.emails ? { emails: bodyParsed.data.emails } : {}),
        ...(bodyParsed.data.externalId ? { externalId: bodyParsed.data.externalId } : {}),
        ...(bodyParsed.data.groups ? { groups: bodyParsed.data.groups } : {})
      });

      adminEvents.publish("identity.scim_sync", {
        workspaceId: scoped.workspaceId,
        action: "user_upsert",
        userId: user.id
      });

      return {
        user
      };
    }
  );

  app.delete(
    "/identity/scim/users/:userId",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const scoped = requireScimBearer(request, reply, scimStore);
      if (!scoped) {
        return;
      }

      const paramsParsed = scimUserParamsSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid SCIM user id"
        });
      }

      const removed = scimStore.removeUser(scoped.workspaceId, paramsParsed.data.userId);
      adminEvents.publish("identity.scim_sync", {
        workspaceId: scoped.workspaceId,
        action: "user_delete",
        userId: paramsParsed.data.userId
      });

      return {
        removed
      };
    }
  );

  app.get(
    "/identity/scim/groups",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const scoped = requireScimBearer(request, reply, scimStore);
      if (!scoped) {
        return;
      }

      const response: ScimGroupsResponse = {
        groups: scimStore.listGroups(scoped.workspaceId)
      };
      return response;
    }
  );

  app.put(
    "/identity/scim/groups/:groupId",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const scoped = requireScimBearer(request, reply, scimStore);
      if (!scoped) {
        return;
      }

      const paramsParsed = scimGroupParamsSchema.safeParse(request.params);
      const bodyParsed = scimGroupBodySchema.safeParse(request.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid SCIM group payload"
        });
      }

      const group = scimStore.upsertGroup(scoped.workspaceId, {
        id: paramsParsed.data.groupId,
        displayName: bodyParsed.data.displayName,
        ...(bodyParsed.data.externalId ? { externalId: bodyParsed.data.externalId } : {}),
        ...(bodyParsed.data.memberUserIds ? { memberUserIds: bodyParsed.data.memberUserIds } : {})
      });

      adminEvents.publish("identity.scim_sync", {
        workspaceId: scoped.workspaceId,
        action: "group_upsert",
        groupId: group.id
      });
      return {
        group
      };
    }
  );

  app.delete(
    "/identity/scim/groups/:groupId",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const scoped = requireScimBearer(request, reply, scimStore);
      if (!scoped) {
        return;
      }

      const paramsParsed = scimGroupParamsSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid SCIM group id"
        });
      }

      const removed = scimStore.removeGroup(scoped.workspaceId, paramsParsed.data.groupId);
      adminEvents.publish("identity.scim_sync", {
        workspaceId: scoped.workspaceId,
        action: "group_delete",
        groupId: paramsParsed.data.groupId
      });

      return {
        removed
      };
    }
  );
}
