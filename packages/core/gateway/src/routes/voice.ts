import type {
  VisionAnalyzeRequest,
  VisionAnalyzeResponse,
  VoiceSynthesizeRequest,
  VoiceSynthesizeResponse,
  VoiceTranscribeRequest,
  VoiceTranscribeResponse
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AdminEventBus } from "../realtime/admin-event-bus.js";
import type { VoiceEngine } from "../voice/engine.js";
import type { WsOriginValidator } from "@clawos/security";

const sttBodySchema = z.object({
  audioBase64: z.string().trim().min(1).optional(),
  text: z.string().trim().min(1).optional(),
  language: z.string().trim().min(1).optional()
});

const ttsBodySchema = z.object({
  text: z.string().trim().min(1),
  voice: z.string().trim().min(1).optional(),
  format: z.enum(["wav", "pcm"]).optional()
});

const visionBodySchema = z.object({
  imageBase64: z.string().trim().min(1),
  prompt: z.string().trim().min(1).optional(),
  mimeType: z.string().trim().min(1).optional()
});

const streamQuerySchema = z.object({
  token: z.string().trim().min(1)
});

const streamMessageSchema = z.object({
  type: z.enum(["transcript", "audio"]),
  text: z.string().trim().min(1).optional(),
  audioBase64: z.string().trim().min(1).optional()
});

interface JwtPayload {
  sub?: string;
  workspaceId?: string;
  role?: string;
}

function emit(socket: { readyState?: number; send: (payload: string) => void }, payload: unknown): void {
  if (typeof socket.readyState === "number" && socket.readyState !== 1) {
    return;
  }
  socket.send(JSON.stringify(payload));
}

export function registerVoiceRoutes(
  app: FastifyInstance,
  voiceEngine: VoiceEngine,
  wsOriginValidator: WsOriginValidator,
  adminEvents: AdminEventBus
): void {
  app.post("/voice/stt", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = sttBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid STT payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: VoiceTranscribeRequest = {
      ...(parsed.data.audioBase64 ? { audioBase64: parsed.data.audioBase64 } : {}),
      ...(parsed.data.text ? { text: parsed.data.text } : {}),
      ...(parsed.data.language ? { language: parsed.data.language } : {})
    };
    if (!payload.audioBase64 && !payload.text) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Either audioBase64 or text must be provided"
      });
    }

    const result: VoiceTranscribeResponse = voiceEngine.transcribe(payload);
    adminEvents.publish("voice.transcribed", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      transcriptChars: result.transcript.length
    });

    return result;
  });

  app.post("/voice/tts", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = ttsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid TTS payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: VoiceSynthesizeRequest = {
      text: parsed.data.text,
      ...(parsed.data.voice ? { voice: parsed.data.voice } : {}),
      ...(parsed.data.format ? { format: parsed.data.format } : {})
    };
    const result: VoiceSynthesizeResponse = voiceEngine.synthesize(payload);
    adminEvents.publish("voice.synthesized", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      textChars: payload.text.length,
      format: payload.format ?? "wav"
    });

    return result;
  });

  app.post("/talk-mode/vision/analyze", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = visionBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid vision payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: VisionAnalyzeRequest = {
      imageBase64: parsed.data.imageBase64,
      ...(parsed.data.prompt ? { prompt: parsed.data.prompt } : {}),
      ...(parsed.data.mimeType ? { mimeType: parsed.data.mimeType } : {})
    };
    const result: VisionAnalyzeResponse = voiceEngine.analyzeImage(payload);
    adminEvents.publish("vision.analyzed", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      tags: result.tags
    });

    return result;
  });

  app.route({
    method: "GET",
    url: "/talk-mode/stream",
    config: {
      auth: false,
      csrf: false
    },
    preValidation: async (request, reply) => {
      const allowed = wsOriginValidator.isAllowed(request.headers.origin);
      if (!allowed) {
        return reply.code(403).send({
          error: "ws_origin_forbidden",
          message: "Origin is not allowed for websocket stream"
        });
      }

      const parsed = streamQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Missing stream token"
        });
      }

      try {
        const claims = app.jwt.verify<JwtPayload>(parsed.data.token);
        if (!claims.sub || !claims.workspaceId) {
          return reply.code(401).send({
            error: "unauthorized",
            message: "Invalid talk-mode token"
          });
        }
      } catch {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid talk-mode token"
        });
      }
    },
    handler: async (_request, reply) =>
      reply.code(426).send({
        error: "upgrade_required",
        message: "Use websocket upgrade for talk-mode stream"
      }),
    wsHandler: (socket, request) => {
      const allowed = wsOriginValidator.isAllowed(request.headers.origin);
      if (!allowed) {
        emit(socket, {
          event: "error",
          reason: "ws_origin_forbidden"
        });
        socket.close();
        return;
      }

      const parsed = streamQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        emit(socket, {
          event: "error",
          reason: "invalid_token"
        });
        socket.close();
        return;
      }

      let claims: JwtPayload;
      try {
        claims = app.jwt.verify<JwtPayload>(parsed.data.token);
      } catch {
        emit(socket, {
          event: "error",
          reason: "unauthorized"
        });
        socket.close();
        return;
      }

      if (!claims.sub || !claims.workspaceId) {
        emit(socket, {
          event: "error",
          reason: "unauthorized"
        });
        socket.close();
        return;
      }

      emit(socket, {
        event: "connected",
        workspaceId: claims.workspaceId,
        userId: claims.sub
      });

      const heartbeat = setInterval(() => {
        emit(socket, {
          event: "heartbeat",
          timestamp: Date.now()
        });
      }, 15000);

      socket.on("message", (raw: Buffer) => {
        let parsedMessage: z.infer<typeof streamMessageSchema>;
        try {
          parsedMessage = streamMessageSchema.parse(
            JSON.parse(raw.toString("utf8")) as Record<string, unknown>
          );
        } catch {
          emit(socket, {
            event: "error",
            reason: "invalid_message"
          });
          return;
        }

        const transcriptInput: VoiceTranscribeRequest =
          parsedMessage.type === "audio"
            ? {
                ...(parsedMessage.audioBase64
                  ? { audioBase64: parsedMessage.audioBase64 }
                  : {})
              }
            : {
                ...(parsedMessage.text ? { text: parsedMessage.text } : {})
              };
        const transcript = voiceEngine.transcribe(transcriptInput);
        const synthesis = voiceEngine.synthesize({
          text: `Echo: ${transcript.transcript}`
        });

        adminEvents.publish("talk.session_event", {
          workspaceId: claims.workspaceId,
          userId: claims.sub,
          transcriptChars: transcript.transcript.length
        });

        emit(socket, {
          event: "transcript",
          data: transcript
        });
        emit(socket, {
          event: "tts",
          data: synthesis
        });
      });

      socket.on("close", () => {
        clearInterval(heartbeat);
      });
    }
  });
}
