import type {
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaEnrollmentRecord,
  MfaPolicyRecord,
  Role,
  UpdateMfaPolicyRequest
} from "@clawos/shared-types";

import { buildOtpAuthUri, generateTotpSecret, maskTotpSecret, validateTotpCode } from "./totp.js";

interface EnrollmentInternal {
  record: MfaEnrollmentRecord;
  secret: string;
}

interface ChallengeInternal {
  id: string;
  workspaceId: string;
  userId: string;
  enrollmentId: string;
  intent: string;
  expiresAtMs: number;
  usedAtMs?: number;
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function isRole(value: unknown): value is Role {
  return value === "owner" || value === "admin" || value === "operator" || value === "viewer";
}

function defaultPolicy(workspaceId: string): MfaPolicyRecord {
  return {
    workspaceId,
    enabled: false,
    requiredRoles: ["owner", "admin"],
    stepUpTtlMinutes: 15,
    criticalActions: ["POST /agents", "PATCH /agents/:id", "DELETE /agents/:id", "PUT /settings/general"],
    updatedAtMs: 0
  };
}

function normalizeIntent(input: string): string {
  return input.trim().replace(/\s+/g, " ");
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

export class InMemoryMfaStore {
  private readonly policiesByWorkspace = new Map<string, MfaPolicyRecord>();
  private readonly enrollmentsByWorkspace = new Map<string, Map<string, EnrollmentInternal>>();
  private readonly challengesById = new Map<string, ChallengeInternal>();

  getPolicy(workspaceId: string): MfaPolicyRecord {
    const existing = this.policiesByWorkspace.get(workspaceId);
    if (existing) {
      return {
        ...existing,
        requiredRoles: [...existing.requiredRoles],
        criticalActions: [...existing.criticalActions]
      };
    }

    const created = defaultPolicy(workspaceId);
    this.policiesByWorkspace.set(workspaceId, created);
    return {
      ...created,
      requiredRoles: [...created.requiredRoles],
      criticalActions: [...created.criticalActions]
    };
  }

  updatePolicy(
    workspaceId: string,
    input: UpdateMfaPolicyRequest,
    updatedByUserId: string
  ): MfaPolicyRecord {
    const current = this.getPolicy(workspaceId);
    const normalizedRoles = Array.isArray(input.requiredRoles)
      ? input.requiredRoles.filter((role): role is Role => isRole(role))
      : current.requiredRoles;
    const normalizedCriticalActions = Array.isArray(input.criticalActions)
      ? input.criticalActions
          .map((entry) => normalizeIntent(entry))
          .filter((entry) => entry.length > 0)
      : current.criticalActions;

    const updated: MfaPolicyRecord = {
      ...current,
      ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
      requiredRoles: normalizedRoles.length > 0 ? normalizedRoles : current.requiredRoles,
      ...(typeof input.stepUpTtlMinutes === "number" &&
      Number.isFinite(input.stepUpTtlMinutes) &&
      input.stepUpTtlMinutes > 0
        ? { stepUpTtlMinutes: Math.floor(input.stepUpTtlMinutes) }
        : {}),
      criticalActions: normalizedCriticalActions,
      updatedAtMs: Date.now(),
      updatedByUserId
    };

    this.policiesByWorkspace.set(workspaceId, updated);
    return {
      ...updated,
      requiredRoles: [...updated.requiredRoles],
      criticalActions: [...updated.criticalActions]
    };
  }

  createEnrollment(input: {
    workspaceId: string;
    userId: string;
    accountName?: string;
    issuer?: string;
  }): MfaEnrollResponse {
    const now = Date.now();
    const enrollmentId = createId("mfaenr");
    const secret = generateTotpSecret();
    const record: MfaEnrollmentRecord = {
      id: enrollmentId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      status: "pending",
      createdAtMs: now
    };

    const workspaceEnrollments =
      this.enrollmentsByWorkspace.get(input.workspaceId) ?? new Map<string, EnrollmentInternal>();
    workspaceEnrollments.set(enrollmentId, {
      record,
      secret
    });
    this.enrollmentsByWorkspace.set(input.workspaceId, workspaceEnrollments);

    const issuer = input.issuer?.trim() || "ClawOS";
    const accountName = input.accountName?.trim() || input.userId;
    const otpauthUri = buildOtpAuthUri({
      issuer,
      accountName,
      secret
    });

    return {
      enrollment: {
        ...record
      },
      otpauthUri,
      secretPreview: maskTotpSecret(secret)
    };
  }

  verifyEnrollment(input: {
    workspaceId: string;
    userId: string;
    enrollmentId: string;
    code: string;
  }): MfaEnrollmentRecord | null {
    const enrollment = this.getEnrollment(input.workspaceId, input.enrollmentId);
    if (!enrollment || enrollment.record.userId !== input.userId) {
      return null;
    }

    if (!validateTotpCode(enrollment.secret, input.code)) {
      return null;
    }

    const now = Date.now();
    const workspaceEnrollments = this.enrollmentsByWorkspace.get(input.workspaceId);
    if (!workspaceEnrollments) {
      return null;
    }

    for (const [enrollmentId, existing] of workspaceEnrollments.entries()) {
      if (existing.record.userId !== input.userId || enrollmentId === input.enrollmentId) {
        continue;
      }
      workspaceEnrollments.set(enrollmentId, {
        ...existing,
        record: {
          ...existing.record,
          status: "disabled"
        }
      });
    }

    const activated: EnrollmentInternal = {
      ...enrollment,
      record: {
        ...enrollment.record,
        status: "active",
        verifiedAtMs: now
      }
    };
    workspaceEnrollments.set(input.enrollmentId, activated);
    return {
      ...activated.record
    };
  }

  hasActiveEnrollment(workspaceId: string, userId: string): boolean {
    return this.findActiveEnrollment(workspaceId, userId) !== null;
  }

  createChallenge(input: {
    workspaceId: string;
    userId: string;
    intent: string;
    ttlMs?: number;
  }): MfaChallengeResponse | null {
    const activeEnrollment = this.findActiveEnrollment(input.workspaceId, input.userId);
    if (!activeEnrollment) {
      return null;
    }

    const intent = normalizeIntent(input.intent);
    if (!intent) {
      return null;
    }

    const now = Date.now();
    const ttlMs = Math.max(30_000, input.ttlMs ?? 5 * 60 * 1000);
    const challenge: ChallengeInternal = {
      id: createId("mfachl"),
      workspaceId: input.workspaceId,
      userId: input.userId,
      enrollmentId: activeEnrollment.record.id,
      intent,
      expiresAtMs: now + ttlMs
    };
    this.challengesById.set(challenge.id, challenge);

    return {
      challengeId: challenge.id,
      intent,
      expiresAtMs: challenge.expiresAtMs
    };
  }

  verifyChallenge(input: {
    workspaceId: string;
    userId: string;
    challengeId: string;
    code: string;
  }): { verified: boolean; intent?: string } {
    const challenge = this.challengesById.get(input.challengeId);
    if (
      !challenge ||
      challenge.workspaceId !== input.workspaceId ||
      challenge.userId !== input.userId ||
      challenge.usedAtMs
    ) {
      return {
        verified: false
      };
    }

    if (challenge.expiresAtMs <= Date.now()) {
      return {
        verified: false
      };
    }

    const enrollment = this.getEnrollment(input.workspaceId, challenge.enrollmentId);
    if (!enrollment || enrollment.record.status !== "active") {
      return {
        verified: false
      };
    }

    const verified = validateTotpCode(enrollment.secret, input.code);
    if (!verified) {
      return {
        verified: false
      };
    }

    this.challengesById.set(challenge.id, {
      ...challenge,
      usedAtMs: Date.now()
    });
    return {
      verified: true,
      intent: challenge.intent
    };
  }

  requiresStepUp(input: { workspaceId: string; role: Role; action: string }): boolean {
    const policy = this.getPolicy(input.workspaceId);
    if (!policy.enabled) {
      return false;
    }

    if (!policy.requiredRoles.includes(input.role)) {
      return false;
    }

    const action = normalizeIntent(input.action);
    if (!action) {
      return false;
    }

    return policy.criticalActions.some((pattern) => {
      const normalizedPattern = normalizeIntent(pattern);
      if (!normalizedPattern) {
        return false;
      }

      return globToRegExp(normalizedPattern).test(action);
    });
  }

  private getEnrollment(workspaceId: string, enrollmentId: string): EnrollmentInternal | null {
    const workspaceEnrollments = this.enrollmentsByWorkspace.get(workspaceId);
    if (!workspaceEnrollments) {
      return null;
    }

    return workspaceEnrollments.get(enrollmentId) ?? null;
  }

  private findActiveEnrollment(workspaceId: string, userId: string): EnrollmentInternal | null {
    const workspaceEnrollments = this.enrollmentsByWorkspace.get(workspaceId);
    if (!workspaceEnrollments) {
      return null;
    }

    for (const enrollment of workspaceEnrollments.values()) {
      if (enrollment.record.userId === userId && enrollment.record.status === "active") {
        return enrollment;
      }
    }

    return null;
  }
}
