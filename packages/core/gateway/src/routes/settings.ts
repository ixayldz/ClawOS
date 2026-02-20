import type {
  ChannelSettingsResponse,
  GeneralSettingsResponse,
  UpdateChannelSettingRequest,
  UpdateGeneralSettingsRequest,
  Role
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { ChannelSettingsStore } from "../settings/store.js";

const paramsSchema = z.object({
  channel: z.enum([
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
});

const bodySchema = z.object({
  enabled: z.boolean()
});

const generalBodySchema = z
  .object({
    defaultModel: z.string().trim().min(1).optional(),
    auditRetentionDays: z.coerce.number().int().min(1).max(3650).optional(),
    maintenanceMode: z.boolean().optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one general settings field must be provided"
  });

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerSettingsRoutes(
  app: FastifyInstance,
  settingsStore: ChannelSettingsStore
): void {
  app.get(
    "/settings/channels",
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

      const response: ChannelSettingsResponse = {
        channels: await settingsStore.list()
      };
      return response;
    }
  );

  app.put("/settings/channels/:channel", async (request, reply) => {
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

    const paramsParsed = paramsSchema.safeParse(request.params);
    const bodyParsed = bodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid settings payload"
      });
    }

    const payload: UpdateChannelSettingRequest = bodyParsed.data;
    const updated = await settingsStore.set(paramsParsed.data.channel, payload.enabled);
    return updated;
  });

  app.get(
    "/settings/general",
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

      const response: GeneralSettingsResponse = {
        settings: await settingsStore.getGeneral()
      };
      return response;
    }
  );

  app.put("/settings/general", async (request, reply) => {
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

    const parsed = generalBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid general settings payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: UpdateGeneralSettingsRequest = {
      ...(parsed.data.defaultModel !== undefined
        ? { defaultModel: parsed.data.defaultModel }
        : {}),
      ...(parsed.data.auditRetentionDays !== undefined
        ? { auditRetentionDays: parsed.data.auditRetentionDays }
        : {}),
      ...(parsed.data.maintenanceMode !== undefined
        ? { maintenanceMode: parsed.data.maintenanceMode }
        : {})
    };

    const updated = await settingsStore.updateGeneral(payload);
    const response: GeneralSettingsResponse = {
      settings: updated
    };
    return response;
  });
}
