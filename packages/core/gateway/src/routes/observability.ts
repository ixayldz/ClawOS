import type {
  OTelStatusResponse,
  Role,
  SiemStatusResponse,
  UpdateOTelConfigRequest,
  UpdateSiemConfigRequest
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryOTelStore } from "../observability/otel/store.js";
import type { InMemorySiemStore } from "../observability/siem/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const siemBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    provider: z.enum(["splunk", "elk", "datadog"]).optional(),
    endpoint: z.string().trim().optional(),
    index: z.string().trim().optional(),
    apiKey: z.string().trim().optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one SIEM field must be provided"
  });

const otelBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    endpoint: z.string().trim().optional(),
    serviceName: z.string().trim().optional(),
    sampleRate: z.coerce.number().min(0).max(1).optional(),
    headers: z.record(z.string(), z.string()).optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one OTel field must be provided"
  });

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerObservabilityRoutes(
  app: FastifyInstance,
  siemStore: InMemorySiemStore,
  otelStore: InMemoryOTelStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/observability/siem",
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

      const response: SiemStatusResponse = {
        config: siemStore.getConfig(authContext.workspaceId),
        recentDeliveries: siemStore.listRecentDeliveries(authContext.workspaceId, 50)
      };
      return response;
    }
  );

  app.put("/observability/siem", async (request, reply) => {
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

    const parsed = siemBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid SIEM config payload"
      });
    }

    const payload: UpdateSiemConfigRequest = {
      ...(typeof parsed.data.enabled === "boolean" ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.provider ? { provider: parsed.data.provider } : {}),
      ...(parsed.data.endpoint !== undefined ? { endpoint: parsed.data.endpoint } : {}),
      ...(parsed.data.index !== undefined ? { index: parsed.data.index } : {}),
      ...(parsed.data.apiKey !== undefined ? { apiKey: parsed.data.apiKey } : {})
    };
    const config = siemStore.updateConfig(authContext.workspaceId, payload, authContext.userId);
    adminEvents.publish("observability.siem_updated", {
      workspaceId: authContext.workspaceId,
      enabled: config.enabled,
      provider: config.provider
    });

    const response: SiemStatusResponse = {
      config,
      recentDeliveries: siemStore.listRecentDeliveries(authContext.workspaceId, 50)
    };
    return response;
  });

  app.get(
    "/observability/otel",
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

      const response: OTelStatusResponse = {
        config: otelStore.getConfig(authContext.workspaceId),
        metrics: otelStore.getMetricsSnapshot(authContext.workspaceId),
        activeTraces: otelStore.countActiveTraces(authContext.workspaceId)
      };
      return response;
    }
  );

  app.put("/observability/otel", async (request, reply) => {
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

    const parsed = otelBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid OTel config payload"
      });
    }

    const payload: UpdateOTelConfigRequest = {
      ...(typeof parsed.data.enabled === "boolean" ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.endpoint !== undefined ? { endpoint: parsed.data.endpoint } : {}),
      ...(parsed.data.serviceName !== undefined ? { serviceName: parsed.data.serviceName } : {}),
      ...(typeof parsed.data.sampleRate === "number" ? { sampleRate: parsed.data.sampleRate } : {}),
      ...(parsed.data.headers ? { headers: parsed.data.headers } : {})
    };
    const config = otelStore.updateConfig(authContext.workspaceId, payload, authContext.userId);
    adminEvents.publish("observability.otel_updated", {
      workspaceId: authContext.workspaceId,
      enabled: config.enabled,
      sampleRate: config.sampleRate
    });

    const response: OTelStatusResponse = {
      config,
      metrics: otelStore.getMetricsSnapshot(authContext.workspaceId),
      activeTraces: otelStore.countActiveTraces(authContext.workspaceId)
    };
    return response;
  });
}
