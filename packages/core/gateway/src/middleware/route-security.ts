import type { FastifyRequest } from "fastify";

export interface RouteSecurityConfig {
  auth?: boolean;
  csrf?: boolean;
  rateLimit?: boolean;
}

export function getRouteSecurityConfig(request: FastifyRequest): RouteSecurityConfig {
  const config = request.routeOptions.config;
  if (!config || typeof config !== "object") {
    return {};
  }

  return config as RouteSecurityConfig;
}

