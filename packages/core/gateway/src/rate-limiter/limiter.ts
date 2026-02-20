import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type { RateLimiterConfig } from "./config.js";
import { getRouteSecurityConfig } from "../middleware/route-security.js";

interface BucketState {
  tokens: number;
  lastRefillAtMs: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function readChannel(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

export class InMemoryTokenBucketLimiter {
  private readonly buckets = new Map<string, BucketState>();

  constructor(private readonly config: RateLimiterConfig) {}

  consume(key: string, nowMs = Date.now()): boolean {
    const state = this.getOrCreateState(key, nowMs);
    this.refill(state, nowMs);

    if (state.tokens < 1) {
      return false;
    }

    state.tokens -= 1;
    this.buckets.set(key, state);
    return true;
  }

  retryAfterSeconds(key: string, nowMs = Date.now()): number {
    const state = this.getOrCreateState(key, nowMs);
    this.refill(state, nowMs);

    if (state.tokens >= 1) {
      return 0;
    }

    const deficit = 1 - state.tokens;
    const minutesToWait = deficit / Math.max(1, this.config.refillPerMinute);
    return Math.max(1, Math.ceil(minutesToWait * 60));
  }

  private getOrCreateState(key: string, nowMs: number): BucketState {
    const existing = this.buckets.get(key);
    if (existing) {
      return existing;
    }

    const created: BucketState = {
      tokens: this.config.capacity,
      lastRefillAtMs: nowMs
    };
    this.buckets.set(key, created);
    return created;
  }

  private refill(state: BucketState, nowMs: number): void {
    const elapsedMs = Math.max(0, nowMs - state.lastRefillAtMs);
    if (elapsedMs === 0) {
      return;
    }

    const tokensToAdd = (elapsedMs / 60000) * this.config.refillPerMinute;
    state.tokens = Math.min(this.config.capacity, state.tokens + tokensToAdd);
    state.lastRefillAtMs = nowMs;
  }
}

function resolveRateChannel(request: FastifyRequest): string | undefined {
  const bodyRecord = asRecord(request.body);
  const queryRecord = asRecord(request.query);

  return (
    readChannel(bodyRecord?.channel) ??
    readChannel(queryRecord?.channel) ??
    readChannel(request.headers["x-channel"]) ??
    readChannel(request.headers["x-clawos-channel"])
  );
}

function buildRateKey(userId: string | undefined, ip: string, channel?: string): string {
  const identity = userId ? `user:${userId}` : `ip:${ip}`;
  const scope = channel ? `channel:${channel}` : "channel:__global__";

  return `${identity}:${scope}`;
}

function buildThrottleMessage(channel?: string): string {
  if (channel) {
    return `Too many requests for channel '${channel}'`;
  }

  return "Too many requests";
}

function buildNotification(channel: string | undefined, retryAfterSeconds: number): string {
  if (channel) {
    return `Rate limit reached for ${channel}. Retry in ${retryAfterSeconds}s.`;
  }

  return `Rate limit reached. Retry in ${retryAfterSeconds}s.`;
}

function buildRateLimiterBody(channel: string | undefined, retryAfterSeconds: number) {
  return {
    error: "rate_limit_exceeded",
    message: buildThrottleMessage(channel),
    retryAfterSeconds,
    notification: buildNotification(channel, retryAfterSeconds),
    ...(channel ? { channel } : {})
  };
}

function buildRateLimitHeaders(reply: FastifyReply, retryAfterSeconds: number): void {
  reply.header("retry-after", String(retryAfterSeconds));
  reply.header("x-rate-limit-notify", "throttled");
}

function buildRateIdentityKey(request: FastifyRequest): string {
  const channel = resolveRateChannel(request);

  return buildRateKey(request.authContext?.userId, request.ip, channel);
}

function buildRateChannel(request: FastifyRequest): string | undefined {
  return resolveRateChannel(request);
}

export function registerRateLimiterMiddleware(
  app: FastifyInstance,
  limiter: InMemoryTokenBucketLimiter
): void {
  app.addHook("preHandler", async (request, reply) => {
    const security = getRouteSecurityConfig(request);
    if (security.rateLimit === false) {
      return;
    }

    const key = buildRateIdentityKey(request);
    const channel = buildRateChannel(request);
    const allowed = limiter.consume(key);

    if (!allowed) {
      const retryAfterSeconds = limiter.retryAfterSeconds(key);
      buildRateLimitHeaders(reply, retryAfterSeconds);

      return reply.code(429).send(buildRateLimiterBody(channel, retryAfterSeconds));
    }
  });
}
