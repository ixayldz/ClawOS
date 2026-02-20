import type { AppConfig } from "../types.js";

export interface RateLimiterConfig {
  capacity: number;
  refillPerMinute: number;
}

export function buildRateLimiterConfig(config: AppConfig): RateLimiterConfig {
  return {
    capacity: config.rateLimitPerMinute,
    refillPerMinute: config.rateLimitPerMinute
  };
}

