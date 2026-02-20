import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";

interface HookConfig {
  whatsappWebhookSecret: string;
  slackWebhookSecret: string;
  telegramWebhookSecret: string;
  agentWebhookSecret: string;
}

const REPLAY_WINDOW_MS = 5 * 60 * 1000;
const replayCache = new Map<string, number>();

const whatsappPayloadSchema = z.object({
  event: z.string().trim().min(1).optional(),
  messages: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        from: z.string().trim().min(1),
        text: z.string().trim().min(1).optional(),
        timestampMs: z.coerce.number().int().positive().optional()
      })
    )
    .optional(),
  raw: z.record(z.string(), z.unknown()).optional()
});

const slackPayloadSchema = z.object({
  type: z.string().trim().min(1).optional(),
  event: z
    .object({
      type: z.string().trim().min(1).optional(),
      user: z.string().trim().min(1).optional(),
      channel: z.string().trim().min(1).optional(),
      text: z.string().trim().min(1).optional(),
      event_ts: z.string().trim().min(1).optional()
    })
    .optional(),
  challenge: z.string().trim().min(1).optional(),
  raw: z.record(z.string(), z.unknown()).optional()
});

const telegramPayloadSchema = z.object({
  update_id: z.coerce.number().int().nonnegative().optional(),
  message: z
    .object({
      message_id: z.coerce.number().int().nonnegative().optional(),
      text: z.string().trim().min(1).optional(),
      date: z.coerce.number().int().optional(),
      from: z
        .object({
          id: z.coerce.number().int().optional()
        })
        .optional(),
      chat: z
        .object({
          id: z.coerce.number().int().optional()
        })
        .optional()
    })
    .optional(),
  raw: z.record(z.string(), z.unknown()).optional()
});

const agentPayloadSchema = z.object({
  traceId: z.string().trim().min(1).optional(),
  status: z.string().trim().min(1).optional(),
  event: z.string().trim().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).optional()
});

function readHeaderValue(rawHeader: string | string[] | undefined): string | undefined {
  if (typeof rawHeader === "string") {
    const value = rawHeader.trim();
    return value.length > 0 ? value : undefined;
  }

  if (Array.isArray(rawHeader)) {
    for (const candidate of rawHeader) {
      const value = candidate.trim();
      if (value.length > 0) {
        return value;
      }
    }
  }

  return undefined;
}

function validateSecret(
  requestSecret: string | undefined,
  expectedSecret: string,
  reply: FastifyReply
): boolean {
  if (requestSecret === expectedSecret) {
    return true;
  }

  reply.code(401).send({
    error: "unauthorized",
    message: "Invalid webhook signature"
  });
  return false;
}

function purgeReplayCache(nowMs: number): void {
  if (replayCache.size === 0) {
    return;
  }

  for (const [key, seenAtMs] of replayCache.entries()) {
    if (nowMs - seenAtMs > REPLAY_WINDOW_MS) {
      replayCache.delete(key);
    }
  }
}

function registerReplayKey(key: string, nowMs: number): boolean {
  purgeReplayCache(nowMs);
  const existing = replayCache.get(key);
  if (existing && nowMs - existing <= REPLAY_WINDOW_MS) {
    return false;
  }

  replayCache.set(key, nowMs);
  return true;
}

function readWebhookId(headers: Record<string, string | string[] | undefined>): string | undefined {
  return readHeaderValue(headers["x-webhook-id"]);
}

export function registerHookRoutes(app: FastifyInstance, adminEvents: AdminEventBus, config: HookConfig): void {
  app.post(
    "/hooks/whatsapp",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const signature = readHeaderValue(request.headers["x-whatsapp-secret"]);
      if (!validateSecret(signature, config.whatsappWebhookSecret, reply)) {
        return;
      }

      const parsed = whatsappPayloadSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid WhatsApp webhook payload"
        });
      }

      const messages = parsed.data.messages ?? [];
      const eventId = messages[0]?.id ?? `wa_${Date.now()}`;
      adminEvents.publish("channel.whatsapp_event", {
        eventId,
        channel: "whatsapp",
        event: parsed.data.event ?? "message",
        messageCount: messages.length,
        ...(messages[0]
          ? {
              from: messages[0].from,
              hasText: typeof messages[0].text === "string"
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

  app.post(
    "/hooks/slack",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const signature = readHeaderValue(request.headers["x-slack-secret"]);
      if (!validateSecret(signature, config.slackWebhookSecret, reply)) {
        return;
      }

      const parsed = slackPayloadSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid Slack webhook payload"
        });
      }

      if (parsed.data.type === "url_verification" && parsed.data.challenge) {
        return reply.code(200).send({
          challenge: parsed.data.challenge
        });
      }

      const eventId = parsed.data.event?.event_ts ?? `slack_${Date.now()}`;
      adminEvents.publish("channel.slack_event", {
        eventId,
        channel: "slack",
        event: parsed.data.event?.type ?? parsed.data.type ?? "event",
        ...(parsed.data.event?.user ? { userId: parsed.data.event.user } : {}),
        ...(parsed.data.event?.channel ? { threadId: parsed.data.event.channel } : {}),
        ...(parsed.data.event?.text
          ? {
              hasText: true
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

  app.post(
    "/hooks/telegram",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const signature = readHeaderValue(request.headers["x-telegram-secret"]);
      if (!validateSecret(signature, config.telegramWebhookSecret, reply)) {
        return;
      }

      const parsed = telegramPayloadSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid Telegram webhook payload"
        });
      }

      const eventId = parsed.data.update_id
        ? `tg_${parsed.data.update_id}`
        : parsed.data.message?.message_id
          ? `tg_msg_${parsed.data.message.message_id}`
          : `tg_${Date.now()}`;

      adminEvents.publish("channel.telegram_event", {
        eventId,
        channel: "telegram",
        event: "update",
        ...(parsed.data.message?.from?.id ? { senderId: String(parsed.data.message.from.id) } : {}),
        ...(parsed.data.message?.chat?.id ? { chatId: String(parsed.data.message.chat.id) } : {}),
        ...(parsed.data.message?.text
          ? {
              hasText: true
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

  app.post(
    "/hooks/agent",
    {
      config: {
        auth: false,
        csrf: false
      }
    },
    async (request, reply) => {
      const signature = readHeaderValue(request.headers["x-agent-webhook-secret"]);
      if (!validateSecret(signature, config.agentWebhookSecret, reply)) {
        return;
      }

      const webhookId = readWebhookId(request.headers);
      if (webhookId) {
        const accepted = registerReplayKey(`agent:${webhookId}`, Date.now());
        if (!accepted) {
          return reply.code(409).send({
            error: "replay_detected",
            message: "Webhook event has already been processed"
          });
        }
      }

      const parsed = agentPayloadSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid agent webhook payload"
        });
      }

      const eventId = webhookId ?? parsed.data.traceId ?? `agent_${Date.now()}`;
      adminEvents.publish("channel.agent_event", {
        eventId,
        event: parsed.data.event ?? "callback",
        ...(parsed.data.traceId ? { traceId: parsed.data.traceId } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.payload ? { payload: parsed.data.payload } : {})
      });

      return reply.code(202).send({
        accepted: true,
        eventId
      });
    }
  );
}
