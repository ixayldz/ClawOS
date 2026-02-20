import type {
  Role,
  SamlAcsRequest,
  SamlAcsResponse,
  SamlLoginInitRequest,
  SamlStatusResponse,
  UpdateSamlConfigRequest
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemorySamlStore } from "../identity/saml/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const roleSchema = z.enum(["owner", "admin", "operator", "viewer"]);

const updateSamlBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    spEntityId: z.string().trim().min(1).optional(),
    acsUrl: z.string().trim().url().optional(),
    sloUrl: z.string().trim().url().optional(),
    idpEntityId: z.string().trim().min(1).optional(),
    idpSsoUrl: z.string().trim().url().optional(),
    idpMetadataXml: z.string().trim().min(1).optional(),
    idpCertificatePem: z.string().trim().min(1).optional(),
    defaultWorkspaceId: z.string().trim().min(1).optional(),
    defaultRole: roleSchema.optional(),
    attributeMapping: z
      .object({
        email: z.string().trim().min(1).optional(),
        displayName: z.string().trim().min(1).optional(),
        externalId: z.string().trim().min(1).optional(),
        groups: z.string().trim().min(1).optional()
      })
      .optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one SAML field must be provided"
  });

const workspaceQuerySchema = z.object({
  workspaceId: z.string().trim().min(1).optional()
});

const samlLoginInitSchema = z.object({
  relayState: z.string().trim().min(1).optional(),
  workspaceId: z.string().trim().min(1).optional()
});

const samlAcsSchema = z.object({
  assertion: z.string().trim().min(1),
  relayState: z.string().trim().min(1).optional()
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerIdentitySamlRoutes(
  app: FastifyInstance,
  samlStore: InMemorySamlStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/identity/saml",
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

      const response: SamlStatusResponse = {
        config: samlStore.getConfig(authContext.workspaceId)
      };
      return response;
    }
  );

  app.put("/identity/saml", async (request, reply) => {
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

    const parsed = updateSamlBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid SAML settings payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const attributeMapping = parsed.data.attributeMapping
      ? {
          ...(parsed.data.attributeMapping.email
            ? { email: parsed.data.attributeMapping.email }
            : {}),
          ...(parsed.data.attributeMapping.displayName
            ? { displayName: parsed.data.attributeMapping.displayName }
            : {}),
          ...(parsed.data.attributeMapping.externalId
            ? { externalId: parsed.data.attributeMapping.externalId }
            : {}),
          ...(parsed.data.attributeMapping.groups
            ? { groups: parsed.data.attributeMapping.groups }
            : {})
        }
      : undefined;
    const payload: UpdateSamlConfigRequest = {
      ...(typeof parsed.data.enabled === "boolean" ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.spEntityId ? { spEntityId: parsed.data.spEntityId } : {}),
      ...(parsed.data.acsUrl ? { acsUrl: parsed.data.acsUrl } : {}),
      ...(parsed.data.sloUrl ? { sloUrl: parsed.data.sloUrl } : {}),
      ...(parsed.data.idpEntityId ? { idpEntityId: parsed.data.idpEntityId } : {}),
      ...(parsed.data.idpSsoUrl ? { idpSsoUrl: parsed.data.idpSsoUrl } : {}),
      ...(parsed.data.idpMetadataXml ? { idpMetadataXml: parsed.data.idpMetadataXml } : {}),
      ...(parsed.data.idpCertificatePem
        ? { idpCertificatePem: parsed.data.idpCertificatePem }
        : {}),
      ...(parsed.data.defaultWorkspaceId
        ? { defaultWorkspaceId: parsed.data.defaultWorkspaceId }
        : {}),
      ...(parsed.data.defaultRole ? { defaultRole: parsed.data.defaultRole } : {}),
      ...(attributeMapping && Object.keys(attributeMapping).length > 0
        ? { attributeMapping }
        : {})
    };

    const config = samlStore.updateConfig(authContext.workspaceId, payload, authContext.userId);
    adminEvents.publish("identity.saml_updated", {
      workspaceId: authContext.workspaceId,
      enabled: config.enabled
    });

    const response: SamlStatusResponse = {
      config
    };
    return response;
  });

  app.get(
    "/identity/saml/metadata",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const parsed = workspaceQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_query",
          message: "Invalid workspace query"
        });
      }

      const workspaceId = parsed.data.workspaceId ?? "default-sso";
      const metadata = samlStore.buildServiceProviderMetadata(workspaceId);
      reply.type("application/xml");
      return metadata;
    }
  );

  app.post(
    "/identity/saml/login/init",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const parsed = samlLoginInitSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid SAML login payload"
        });
      }

      const payload: SamlLoginInitRequest = {
        ...(parsed.data.relayState ? { relayState: parsed.data.relayState } : {}),
        ...(parsed.data.workspaceId ? { workspaceId: parsed.data.workspaceId } : {})
      };
      const workspaceId = parsed.data.workspaceId ?? "default-sso";
      return samlStore.createLoginInitResponse(workspaceId, payload);
    }
  );

  app.post(
    "/identity/saml/acs",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const queryParsed = workspaceQuerySchema.safeParse(request.query);
      const bodyParsed = samlAcsSchema.safeParse(request.body);
      if (!queryParsed.success || !bodyParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid SAML assertion payload"
        });
      }

      const workspaceId = queryParsed.data.workspaceId ?? "default-sso";
      const payload: SamlAcsRequest = {
        assertion: bodyParsed.data.assertion,
        ...(bodyParsed.data.relayState ? { relayState: bodyParsed.data.relayState } : {})
      };

      try {
        const identity = samlStore.resolveIdentityFromAssertion(workspaceId, payload);
        const token = app.jwt.sign({
          sub: identity.userId,
          role: identity.role,
          workspaceId: identity.workspaceId,
          authLevel: "standard"
        });

        const response: SamlAcsResponse = {
          token,
          userId: identity.userId,
          workspaceId: identity.workspaceId,
          role: identity.role
        };
        return response;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid assertion";
        return reply.code(400).send({
          error: "invalid_request",
          message
        });
      }
    }
  );
}
