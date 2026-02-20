import type {
  LdapConfigResponse,
  LdapSyncRequest,
  Role,
  UpdateLdapConfigRequest
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryLdapStore } from "../identity/ldap/store.js";
import type { InMemoryScimStore } from "../identity/scim/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const updateLdapSchema = z
  .object({
    enabled: z.boolean().optional(),
    host: z.string().trim().min(1).optional(),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    useTls: z.boolean().optional(),
    bindDn: z.string().trim().min(1).optional(),
    bindSecret: z.string().trim().min(1).optional(),
    baseDn: z.string().trim().min(1).optional(),
    userFilter: z.string().trim().min(1).optional(),
    groupFilter: z.string().trim().min(1).optional(),
    defaultWorkspaceId: z.string().trim().min(1).optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one LDAP field must be provided"
  });

const ldapSyncSchema = z.object({
  dryRun: z.boolean().optional(),
  users: z
    .array(
      z.object({
        userName: z.string().trim().min(1),
        displayName: z.string().trim().min(1).optional(),
        email: z.string().trim().email().optional(),
        groups: z.array(z.string().trim().min(1)).optional()
      })
    )
    .optional()
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerIdentityLdapRoutes(
  app: FastifyInstance,
  ldapStore: InMemoryLdapStore,
  scimStore: InMemoryScimStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/identity/ldap",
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

      const response: LdapConfigResponse = {
        config: ldapStore.getConfig(authContext.workspaceId)
      };
      return response;
    }
  );

  app.put("/identity/ldap", async (request, reply) => {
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

    const parsed = updateLdapSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid LDAP config payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: UpdateLdapConfigRequest = {
      ...(typeof parsed.data.enabled === "boolean" ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.host ? { host: parsed.data.host } : {}),
      ...(typeof parsed.data.port === "number" ? { port: parsed.data.port } : {}),
      ...(typeof parsed.data.useTls === "boolean" ? { useTls: parsed.data.useTls } : {}),
      ...(parsed.data.bindDn ? { bindDn: parsed.data.bindDn } : {}),
      ...(parsed.data.bindSecret ? { bindSecret: parsed.data.bindSecret } : {}),
      ...(parsed.data.baseDn ? { baseDn: parsed.data.baseDn } : {}),
      ...(parsed.data.userFilter ? { userFilter: parsed.data.userFilter } : {}),
      ...(parsed.data.groupFilter ? { groupFilter: parsed.data.groupFilter } : {}),
      ...(parsed.data.defaultWorkspaceId
        ? { defaultWorkspaceId: parsed.data.defaultWorkspaceId }
        : {})
    };

    const config = ldapStore.updateConfig(authContext.workspaceId, payload, authContext.userId);
    const response: LdapConfigResponse = {
      config
    };
    return response;
  });

  app.post("/identity/ldap/sync", async (request, reply) => {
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

    const parsed = ldapSyncSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid LDAP sync payload"
      });
    }

    const users = parsed.data.users?.map((entry) => ({
      userName: entry.userName,
      ...(entry.displayName ? { displayName: entry.displayName } : {}),
      ...(entry.email ? { email: entry.email } : {}),
      ...(entry.groups ? { groups: entry.groups } : {})
    }));
    const payload: LdapSyncRequest = {
      ...(typeof parsed.data.dryRun === "boolean" ? { dryRun: parsed.data.dryRun } : {}),
      ...(users ? { users } : {})
    };
    const result = ldapStore.syncUsersFromPayload(authContext.workspaceId, payload, scimStore);

    adminEvents.publish("identity.ldap_sync", {
      workspaceId: authContext.workspaceId,
      dryRun: result.dryRun,
      syncedUsers: result.syncedUsers,
      syncedGroups: result.syncedGroups
    });
    return result;
  });
}
