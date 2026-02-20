import type {
  MarketplaceCreateSkillRequest,
  MarketplaceCreateSkillResponse,
  MarketplaceCreateVersionRequest,
  MarketplaceCreateVersionResponse,
  MarketplacePublishSkillRequest,
  MarketplacePublishSkillResponse,
  MarketplaceSkillDetailResponse,
  MarketplaceSkillsResponse,
  MarketplaceTakedownSkillRequest,
  MarketplaceTakedownSkillResponse,
  PublisherKeyUpsertRequest,
  PublisherKeyUpsertResponse,
  PublisherKycSessionRequest,
  PublisherKycSessionResponse,
  PublisherKycWebhookRequest,
  PublisherKycWebhookResponse,
  PublisherStatusResponse,
  PublisherUpsertRequest,
  PublisherUpsertResponse,
  Role,
  SkillHarnessRunRequest,
  SkillHarnessRunResponse,
  SkillRuntimeEventRequest,
  SkillRuntimeEventResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryMarketplaceStore } from "../marketplace/store.js";
import { MarketplaceGateError } from "../marketplace/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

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

const upsertPublisherBodySchema = z.object({
  displayName: z.string().trim().min(2)
});

const upsertPublisherKeyBodySchema = z.object({
  algorithm: z.literal("gpg"),
  armoredPublicKey: z.string().trim().min(32)
});

const createKycSessionBodySchema = z.object({
  returnUrl: z.string().trim().url().optional()
});

const kycWebhookBodySchema = z.object({
  externalSessionId: z.string().trim().min(1),
  status: z.enum(["verified", "rejected"])
});

const createSkillBodySchema = z.object({
  slug: z.string().trim().min(1),
  name: z.string().trim().min(1),
  description: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional()
});

const createVersionBodySchema = z.object({
  version: z.string().trim().min(1),
  manifest: z.object({
    name: z.string().trim().min(1),
    version: z.string().trim().min(1),
    description: z.string().trim().min(1).optional(),
    permissions: z.object({
      tools: z.array(z.string().trim().min(1)).min(1),
      domains: z.array(z.string().trim().min(1)).optional(),
      paths: z.array(z.string().trim().min(1)).optional(),
      maxTimeoutMs: z.coerce.number().int().positive().optional()
    }),
    entrypoint: z.string().trim().min(1).optional()
  }),
  signature: z.string().trim().min(1),
  artifactDigest: z.string().trim().min(1),
  sbom: z.string().trim().min(1).optional()
});

const publishSkillBodySchema = z.object({
  versionId: z.string().trim().min(1)
});

const takedownSkillBodySchema = z.object({
  reason: z.string().trim().min(4)
});

const harnessBodySchema = z.object({
  skillId: z.string().trim().min(1),
  versionId: z.string().trim().min(1).optional(),
  scenario: z.string().trim().min(1),
  expectedTools: z.array(z.string().trim().min(1)).optional()
});

const runtimeEventBodySchema = z.object({
  skillId: z.string().trim().min(1),
  versionId: z.string().trim().min(1).optional(),
  event: z.string().trim().min(1),
  detail: z.string().trim().min(1).optional()
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

function toGatewayError(
  error: unknown
): {
  code: number;
  body: {
    error: string;
    message: string;
  };
} {
  if (error instanceof MarketplaceGateError) {
    switch (error.code) {
      case "publisher_not_found":
      case "skill_not_found":
      case "version_not_found":
        return {
          code: 404,
          body: {
            error: error.code,
            message: error.message
          }
        };
      case "publisher_not_verified":
      case "signature_not_verified":
      case "scan_not_passed":
        return {
          code: 409,
          body: {
            error: error.code,
            message: error.message
          }
        };
      default:
        return {
          code: 400,
          body: {
            error: error.code,
            message: error.message
          }
        };
    }
  }

  return {
    code: 500,
    body: {
      error: "internal_error",
      message: "Unexpected marketplace error"
    }
  };
}

export function registerMarketplaceRoutes(
  app: FastifyInstance,
  marketplaceStore: InMemoryMarketplaceStore,
  adminEvents: AdminEventBus,
  webhookSecret: string
): void {
  app.get(
    "/marketplace/skills",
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

      const parsed = listSkillsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid marketplace search query"
        });
      }

      const response: MarketplaceSkillsResponse = marketplaceStore.listSkills(authContext.workspaceId, {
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

  app.get(
    "/marketplace/skills/:skillId",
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

      const paramsParsed = skillIdParamsSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid skill id"
        });
      }

      const details = marketplaceStore.getSkillDetails(authContext.workspaceId, paramsParsed.data.skillId);
      if (!details) {
        return reply.code(404).send({
          error: "not_found",
          message: "Skill not found"
        });
      }

      const response: MarketplaceSkillDetailResponse = details;
      return response;
    }
  );

  app.post("/marketplace/publishers/me", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = upsertPublisherBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid publisher payload"
      });
    }

    const payload: PublisherUpsertRequest = {
      displayName: parsed.data.displayName
    };
    const publisher = marketplaceStore.upsertPublisher(authContext.workspaceId, authContext.userId, payload);
    const response: PublisherUpsertResponse = {
      publisher
    };
    return reply.code(201).send(response);
  });

  app.get(
    "/marketplace/publishers/me",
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

      const publisher = marketplaceStore.getPublisherByUser(authContext.workspaceId, authContext.userId);
      if (!publisher) {
        return reply.code(404).send({
          error: "not_found",
          message: "Publisher not found"
        });
      }

      const response: PublisherStatusResponse = {
        publisher,
        verifications: marketplaceStore.listPublisherVerifications(
          authContext.workspaceId,
          publisher.id
        ),
        keys: marketplaceStore.listPublisherKeys(authContext.workspaceId, publisher.id)
      };
      return response;
    }
  );

  app.post("/marketplace/publishers/me/keys", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = upsertPublisherKeyBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid publisher key payload"
      });
    }

    const publisher = marketplaceStore.getPublisherByUser(authContext.workspaceId, authContext.userId);
    if (!publisher) {
      return reply.code(404).send({
        error: "not_found",
        message: "Publisher not found"
      });
    }

    const payload: PublisherKeyUpsertRequest = {
      algorithm: parsed.data.algorithm,
      armoredPublicKey: parsed.data.armoredPublicKey
    };
    const key = marketplaceStore.upsertPublisherKey(
      authContext.workspaceId,
      publisher.id,
      payload.armoredPublicKey
    );
    const response: PublisherKeyUpsertResponse = {
      key
    };
    return reply.code(201).send(response);
  });

  app.post("/publishers/kyc/session", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = createKycSessionBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid KYC session payload"
      });
    }

    const payload: PublisherKycSessionRequest = {
      ...(parsed.data.returnUrl ? { returnUrl: parsed.data.returnUrl } : {})
    };
    const result = marketplaceStore.createKycSession(authContext.workspaceId, authContext.userId, payload);
    const response: PublisherKycSessionResponse = {
      verification: result.verification,
      redirectUrl: result.redirectUrl
    };
    return reply.code(201).send(response);
  });

  app.post(
    "/publishers/kyc/webhook",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const signature = request.headers["x-kyc-webhook-secret"];
      if (signature !== webhookSecret) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid webhook signature"
        });
      }

      const parsed = kycWebhookBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid KYC webhook payload"
        });
      }

      const payload: PublisherKycWebhookRequest = {
        externalSessionId: parsed.data.externalSessionId,
        status: parsed.data.status
      };
      const updated = marketplaceStore.handleKycWebhook(
        request.headers["x-workspace-id"]?.toString() ?? "default-workspace",
        payload.externalSessionId,
        payload.status
      );
      if (!updated) {
        return reply.code(404).send({
          error: "not_found",
          message: "KYC session not found"
        });
      }

      if (updated.publisher.verificationStatus === "verified") {
        adminEvents.publish("marketplace.publisher_verified", {
          workspaceId: updated.publisher.workspaceId,
          publisherId: updated.publisher.id
        });
      }

      const response: PublisherKycWebhookResponse = {
        verification: updated.verification,
        publisher: updated.publisher
      };
      return response;
    }
  );

  app.post("/marketplace/skills", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = createSkillBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid skill creation payload"
      });
    }

    const publisher = marketplaceStore.getPublisherByUser(authContext.workspaceId, authContext.userId);
    if (!publisher) {
      return reply.code(404).send({
        error: "not_found",
        message: "Publisher not found"
      });
    }

    const payload: MarketplaceCreateSkillRequest = {
      slug: parsed.data.slug,
      name: parsed.data.name,
      ...(parsed.data.description ? { description: parsed.data.description } : {}),
      ...(parsed.data.category ? { category: parsed.data.category } : {})
    };
    const skill = marketplaceStore.createSkill(authContext.workspaceId, publisher.id, payload);
    const response: MarketplaceCreateSkillResponse = {
      skill
    };
    return reply.code(201).send(response);
  });

  app.post("/marketplace/skills/:skillId/versions", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = skillIdParamsSchema.safeParse(request.params);
    const bodyParsed = createVersionBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid skill version payload"
      });
    }

    try {
      const payload: MarketplaceCreateVersionRequest = {
        version: bodyParsed.data.version,
        manifest: {
          name: bodyParsed.data.manifest.name,
          version: bodyParsed.data.manifest.version,
          permissions: {
            tools: bodyParsed.data.manifest.permissions.tools,
            ...(bodyParsed.data.manifest.permissions.domains
              ? { domains: bodyParsed.data.manifest.permissions.domains }
              : {}),
            ...(bodyParsed.data.manifest.permissions.paths
              ? { paths: bodyParsed.data.manifest.permissions.paths }
              : {}),
            ...(typeof bodyParsed.data.manifest.permissions.maxTimeoutMs === "number"
              ? { maxTimeoutMs: bodyParsed.data.manifest.permissions.maxTimeoutMs }
              : {})
          },
          ...(bodyParsed.data.manifest.description
            ? { description: bodyParsed.data.manifest.description }
            : {}),
          ...(bodyParsed.data.manifest.entrypoint ? { entrypoint: bodyParsed.data.manifest.entrypoint } : {})
        },
        signature: bodyParsed.data.signature,
        artifactDigest: bodyParsed.data.artifactDigest,
        ...(bodyParsed.data.sbom ? { sbom: bodyParsed.data.sbom } : {})
      };
      const result = marketplaceStore.createVersion(
        authContext.workspaceId,
        paramsParsed.data.skillId,
        payload
      );

      adminEvents.publish("marketplace.scan_completed", {
        workspaceId: authContext.workspaceId,
        skillId: paramsParsed.data.skillId,
        versionId: result.version.id,
        status: result.scan.status
      });

      const response: MarketplaceCreateVersionResponse = {
        version: result.version,
        scan: result.scan
      };
      return reply.code(201).send(response);
    } catch (error) {
      const mapped = toGatewayError(error);
      return reply.code(mapped.code).send(mapped.body);
    }
  });

  app.post("/marketplace/skills/:skillId/publish", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = skillIdParamsSchema.safeParse(request.params);
    const bodyParsed = publishSkillBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid publish payload"
      });
    }

    try {
      const payload: MarketplacePublishSkillRequest = {
        versionId: bodyParsed.data.versionId
      };
      const outcome = marketplaceStore.publishSkill(
        authContext.workspaceId,
        authContext.userId,
        paramsParsed.data.skillId,
        payload
      );
      adminEvents.publish("marketplace.skill_published", {
        workspaceId: authContext.workspaceId,
        skillId: outcome.skill.id,
        version: outcome.version.version,
        trustScore: outcome.trustScore
      });

      const response: MarketplacePublishSkillResponse = outcome;
      return response;
    } catch (error) {
      const mapped = toGatewayError(error);
      return reply.code(mapped.code).send(mapped.body);
    }
  });

  app.post("/marketplace/skills/:skillId/takedown", async (request, reply) => {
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
    const bodyParsed = takedownSkillBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid takedown payload"
      });
    }

    try {
      const payload: MarketplaceTakedownSkillRequest = {
        reason: bodyParsed.data.reason
      };
      const outcome = marketplaceStore.takedownSkill(authContext.workspaceId, paramsParsed.data.skillId, payload);
      adminEvents.publish("marketplace.skill_takedown", {
        workspaceId: authContext.workspaceId,
        skillId: outcome.skill.id,
        reason: outcome.takedown.reason
      });

      const response: MarketplaceTakedownSkillResponse = outcome;
      return response;
    } catch (error) {
      const mapped = toGatewayError(error);
      return reply.code(mapped.code).send(mapped.body);
    }
  });

  app.post("/skills/harness/run", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = harnessBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid skill harness payload"
      });
    }

    const payload: SkillHarnessRunRequest = {
      skillId: parsed.data.skillId,
      ...(parsed.data.versionId ? { versionId: parsed.data.versionId } : {}),
      scenario: parsed.data.scenario,
      ...(parsed.data.expectedTools ? { expectedTools: parsed.data.expectedTools } : {})
    };
    const response: SkillHarnessRunResponse = marketplaceStore.runHarness(authContext.workspaceId, payload);
    return response;
  });

  app.post("/marketplace/runtime/events", async (request, reply) => {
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

    const parsed = runtimeEventBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid runtime event payload"
      });
    }

    try {
      const payload: SkillRuntimeEventRequest = {
        skillId: parsed.data.skillId,
        ...(parsed.data.versionId ? { versionId: parsed.data.versionId } : {}),
        event: parsed.data.event,
        ...(parsed.data.detail ? { detail: parsed.data.detail } : {})
      };
      const result = marketplaceStore.recordRuntimeEvent(
        authContext.workspaceId,
        payload.skillId,
        payload.versionId,
        payload.event,
        payload.detail
      );

      if (result.anomalies.length > 0) {
        adminEvents.publish("marketplace.anomaly_detected", {
          workspaceId: authContext.workspaceId,
          skillId: payload.skillId,
          count: result.anomalies.length
        });
      }
      if (result.takedowns.length > 0) {
        adminEvents.publish("marketplace.skill_takedown", {
          workspaceId: authContext.workspaceId,
          skillId: payload.skillId,
          reason: result.takedowns[0]?.reason ?? "Auto takedown"
        });
      }

      const response: SkillRuntimeEventResponse = result;
      return response;
    } catch (error) {
      const mapped = toGatewayError(error);
      return reply.code(mapped.code).send(mapped.body);
    }
  });
}
