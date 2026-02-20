import type { Role, UserAuthLevel } from "@clawos/shared-types";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { InMemoryMfaStore } from "../identity/mfa/store.js";
import { getRouteSecurityConfig } from "./route-security.js";

export interface AuthContext {
  userId: string;
  role: Role;
  workspaceId: string;
  authLevel: UserAuthLevel;
}

declare module "fastify" {
  interface FastifyRequest {
    authContext?: AuthContext;
  }
}

interface JwtPayload {
  sub?: string;
  role?: Role;
  workspaceId?: string;
  authLevel?: UserAuthLevel;
}

interface StepUpJwtPayload extends JwtPayload {
  authLevel?: UserAuthLevel;
}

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

function getHeaderWorkspaceId(rawHeader: string | string[] | undefined): string | undefined {
  return readHeaderValue(rawHeader);
}

function resolveActionKey(request: FastifyRequest): string {
  const fromRequestUrl = request.url.split("?")[0] ?? "/";
  const routePathRaw = request.routeOptions.url ?? fromRequestUrl;
  const routePath = routePathRaw.length > 0 ? routePathRaw : "/";
  const normalizedPath = routePath.startsWith("/api/v1") ? routePath.slice("/api/v1".length) : routePath;
  return `${request.method.toUpperCase()} ${normalizedPath.length > 0 ? normalizedPath : "/"}`;
}

function isMfaLifecycleAction(action: string): boolean {
  return action.includes(" /identity/mfa/challenge") || action.includes(" /identity/mfa/verify");
}

async function verifyStepUpToken(
  app: FastifyInstance,
  stepUpToken: string,
  expectedUserId: string,
  expectedWorkspaceId: string
): Promise<boolean> {
  try {
    const payload = (await app.jwt.verify(stepUpToken)) as StepUpJwtPayload;
    return (
      payload.sub === expectedUserId &&
      payload.workspaceId === expectedWorkspaceId &&
      payload.authLevel === "step_up"
    );
  } catch {
    return false;
  }
}

function resolveWorkspaceId(
  claims: JwtPayload,
  workspaceHeader: string | string[] | undefined,
  allowHeaderOverride: boolean
): string {
  if (allowHeaderOverride) {
    const fromHeader = getHeaderWorkspaceId(workspaceHeader);
    if (fromHeader) {
      return fromHeader;
    }
  }

  const fromClaim = claims.workspaceId?.trim();
  if (fromClaim && fromClaim.length > 0) {
    return fromClaim;
  }

  return `default-${claims.sub ?? "anonymous"}`;
}

export interface AuthMiddlewareOptions {
  allowWorkspaceHeaderOverride?: boolean;
  mfaStore?: InMemoryMfaStore;
}

export function registerAuthMiddleware(
  app: FastifyInstance,
  options: AuthMiddlewareOptions = {}
): void {
  const allowWorkspaceHeaderOverride = options.allowWorkspaceHeaderOverride === true;
  const mfaStore = options.mfaStore;

  app.addHook("preHandler", async (request, reply) => {
    const security = getRouteSecurityConfig(request);
    if (security.auth === false) {
      return;
    }

    try {
      await request.jwtVerify<JwtPayload>();
      const claims = request.user as JwtPayload | undefined;

      if (!claims?.sub) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Missing user claim in JWT"
        });
      }

      const workspaceId = resolveWorkspaceId(
        claims,
        request.headers["x-workspace-id"],
        allowWorkspaceHeaderOverride
      );
      let authLevel: UserAuthLevel = "standard";
      const stepUpToken = readHeaderValue(request.headers["x-step-up-token"]);
      if (stepUpToken) {
        const isValidStepUpToken = await verifyStepUpToken(
          app,
          stepUpToken,
          claims.sub,
          workspaceId
        );
        authLevel = isValidStepUpToken ? "step_up" : "standard";
      }

      const role = claims.role ?? "viewer";
      if (mfaStore) {
        const actionKey = resolveActionKey(request);
        if (!isMfaLifecycleAction(actionKey)) {
          const requiresStepUp = mfaStore.requiresStepUp({
            workspaceId,
            role,
            action: actionKey
          });
          if (requiresStepUp && authLevel !== "step_up") {
            return reply.code(403).send({
              error: "mfa_required",
              message: "MFA step-up verification required for this action"
            });
          }
        }
      }

      request.authContext = {
        userId: claims.sub,
        role,
        workspaceId,
        authLevel
      };
    } catch {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Invalid or missing token"
      });
    }
  });
}
