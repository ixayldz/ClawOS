import type { ChannelHealthResponse } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";

import type { InMemoryChannelHealthStore } from "../channel-health/store.js";
import type { ChannelSettingsStore } from "../settings/store.js";

export function registerChannelRoutes(
  app: FastifyInstance,
  settingsStore: ChannelSettingsStore,
  channelHealthStore: InMemoryChannelHealthStore
): void {
  app.get(
    "/channels/health",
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

      const response: ChannelHealthResponse = channelHealthStore.list({
        channels: await settingsStore.list()
      });
      return response;
    }
  );
}
