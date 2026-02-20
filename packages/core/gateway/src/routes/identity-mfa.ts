import type {
  MfaPolicyResponse,
  MfaVerifyEnrollmentRequest,
  MfaVerifyRequest,
  Role,
  UpdateMfaPolicyRequest
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryMfaStore } from "../identity/mfa/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const updatePolicySchema = z
  .object({
    enabled: z.boolean().optional(),
    requiredRoles: z.array(z.enum(["owner", "admin", "operator", "viewer"])).optional(),
    stepUpTtlMinutes: z.coerce.number().int().min(1).max(24 * 60).optional(),
    criticalActions: z.array(z.string().trim().min(1)).optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one MFA policy field must be provided"
  });

const enrollSchema = z.object({
  accountName: z.string().trim().min(1).optional(),
  issuer: z.string().trim().min(1).optional()
});

const verifyEnrollmentSchema = z.object({
  enrollmentId: z.string().trim().min(1),
  code: z.string().trim().min(6).max(10)
});

const challengeSchema = z.object({
  intent: z.string().trim().min(1)
});

const verifyChallengeSchema = z.object({
  challengeId: z.string().trim().min(1),
  code: z.string().trim().min(6).max(10)
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerIdentityMfaRoutes(
  app: FastifyInstance,
  mfaStore: InMemoryMfaStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/identity/mfa/policy",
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

      const response: MfaPolicyResponse = {
        policy: mfaStore.getPolicy(authContext.workspaceId)
      };
      return response;
    }
  );

  app.put("/identity/mfa/policy", async (request, reply) => {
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

    const parsed = updatePolicySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid MFA policy payload"
      });
    }

    const payload: UpdateMfaPolicyRequest = {
      ...(typeof parsed.data.enabled === "boolean" ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.requiredRoles ? { requiredRoles: parsed.data.requiredRoles } : {}),
      ...(typeof parsed.data.stepUpTtlMinutes === "number"
        ? { stepUpTtlMinutes: parsed.data.stepUpTtlMinutes }
        : {}),
      ...(parsed.data.criticalActions ? { criticalActions: parsed.data.criticalActions } : {})
    };
    const policy = mfaStore.updatePolicy(authContext.workspaceId, payload, authContext.userId);
    const response: MfaPolicyResponse = {
      policy
    };
    return response;
  });

  app.post("/identity/mfa/enroll", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = enrollSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid MFA enrollment payload"
      });
    }

    const response = mfaStore.createEnrollment({
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      ...(parsed.data.accountName ? { accountName: parsed.data.accountName } : {}),
      ...(parsed.data.issuer ? { issuer: parsed.data.issuer } : {})
    });
    return reply.code(201).send(response);
  });

  app.post("/identity/mfa/enroll/verify", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = verifyEnrollmentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid MFA enrollment verify payload"
      });
    }

    const payload: MfaVerifyEnrollmentRequest = {
      enrollmentId: parsed.data.enrollmentId,
      code: parsed.data.code
    };
    const enrollment = mfaStore.verifyEnrollment({
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      enrollmentId: payload.enrollmentId,
      code: payload.code
    });
    if (!enrollment) {
      return reply.code(400).send({
        error: "invalid_code",
        message: "MFA enrollment code is invalid"
      });
    }

    return {
      enrollment
    };
  });

  app.post("/identity/mfa/challenge", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = challengeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid MFA challenge payload"
      });
    }

    const challenge = mfaStore.createChallenge({
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      intent: parsed.data.intent
    });
    if (!challenge) {
      return reply.code(400).send({
        error: "missing_enrollment",
        message: "Active MFA enrollment is required before challenge"
      });
    }

    adminEvents.publish("identity.mfa_challenge", {
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      challengeId: challenge.challengeId
    });
    return challenge;
  });

  app.post("/identity/mfa/verify", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = verifyChallengeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid MFA verify payload"
      });
    }

    const payload: MfaVerifyRequest = {
      challengeId: parsed.data.challengeId,
      code: parsed.data.code
    };
    const verification = mfaStore.verifyChallenge({
      workspaceId: authContext.workspaceId,
      userId: authContext.userId,
      challengeId: payload.challengeId,
      code: payload.code
    });
    if (!verification.verified) {
      return reply.code(400).send({
        error: "invalid_code",
        message: "MFA verification failed"
      });
    }

    const policy = mfaStore.getPolicy(authContext.workspaceId);
    const expiresAtMs = Date.now() + policy.stepUpTtlMinutes * 60 * 1000;
    const stepUpToken = app.jwt.sign(
      {
        sub: authContext.userId,
        role: authContext.role,
        workspaceId: authContext.workspaceId,
        authLevel: "step_up",
        ...(verification.intent ? { intent: verification.intent } : {})
      },
      {
        expiresIn: `${policy.stepUpTtlMinutes}m`
      }
    );

    return {
      verified: true,
      stepUpToken,
      expiresAtMs
    };
  });
}
