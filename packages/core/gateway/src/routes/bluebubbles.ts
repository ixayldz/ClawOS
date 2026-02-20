import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const blueBubblesPayloadSchema = z.object({
  message: z
    .object({
      id: z.string().trim().min(1),
      text: z.string().trim().min(1).optional(),
      senderId: z.string().trim().min(1),
      chatId: z.string().trim().min(1),
      timestampMs: z.coerce.number().int().positive().optional()
    })
    .optional(),
  event: z.string().trim().min(1).optional(),
  raw: z.record(z.string(), z.unknown()).optional()
});

export function registerBlueBubblesHookRoute(
  app: FastifyInstance,
  adminEvents: AdminEventBus,
  webhookSecret: string
): void {
  app.post(
    "/hooks/bluebubbles",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const signature = request.headers["x-bluebubbles-secret"];
      if (signature !== webhookSecret) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid BlueBubbles webhook signature"
        });
      }

      const parsed = blueBubblesPayloadSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid BlueBubbles payload",
          details: parsed.error.issues.map((issue) => issue.message)
        });
      }

      const eventId = parsed.data.message?.id ?? `bb_${Date.now()}`;
      adminEvents.publish("channel.imessage_event", {
        eventId,
        event: parsed.data.event ?? "message",
        channel: "imessage",
        ...(parsed.data.message
          ? {
              senderId: parsed.data.message.senderId,
              chatId: parsed.data.message.chatId,
              hasText: typeof parsed.data.message.text === "string"
            }
          : {}),
        ...(parsed.data.raw ? { raw: parsed.data.raw } : {})
      });

      return reply.code(202).send({
        accepted: true,
        eventId
      });
    }
  );
}
