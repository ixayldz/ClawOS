import { describe, expect, it } from "vitest";

import { InMemoryMfaStore } from "../../src/identity/mfa/store.js";
import { generateTotpCode, generateTotpSecret, validateTotpCode } from "../../src/identity/mfa/totp.js";

describe("MFA TOTP", () => {
  it("generates and validates totp code", () => {
    const secret = generateTotpSecret();
    const code = generateTotpCode(secret);
    expect(code).toHaveLength(6);
    expect(validateTotpCode(secret, code)).toBe(true);
  });
});

describe("InMemoryMfaStore", () => {
  it("enrolls user and verifies challenge flow", () => {
    const store = new InMemoryMfaStore();
    const enrollment = store.createEnrollment({
      workspaceId: "workspace-1",
      userId: "user-1",
      issuer: "ClawOS Test"
    });
    const secret = new URL(enrollment.otpauthUri).searchParams.get("secret");
    if (!secret) {
      throw new Error("Secret missing in otpauth URI");
    }

    const verifiedEnrollment = store.verifyEnrollment({
      workspaceId: "workspace-1",
      userId: "user-1",
      enrollmentId: enrollment.enrollment.id,
      code: generateTotpCode(secret)
    });
    expect(verifiedEnrollment?.status).toBe("active");

    const challenge = store.createChallenge({
      workspaceId: "workspace-1",
      userId: "user-1",
      intent: "POST /agents"
    });
    expect(challenge?.challengeId).toBeTypeOf("string");
    if (!challenge) {
      throw new Error("Challenge was not created");
    }

    const verification = store.verifyChallenge({
      workspaceId: "workspace-1",
      userId: "user-1",
      challengeId: challenge.challengeId,
      code: generateTotpCode(secret)
    });
    expect(verification.verified).toBe(true);
  });

  it("matches critical action patterns when policy is enabled", () => {
    const store = new InMemoryMfaStore();
    store.updatePolicy(
      "workspace-2",
      {
        enabled: true,
        requiredRoles: ["admin"],
        criticalActions: ["POST /agents", "PUT /settings/*"]
      },
      "owner-1"
    );

    expect(
      store.requiresStepUp({
        workspaceId: "workspace-2",
        role: "admin",
        action: "POST /agents"
      })
    ).toBe(true);
    expect(
      store.requiresStepUp({
        workspaceId: "workspace-2",
        role: "admin",
        action: "PUT /settings/general"
      })
    ).toBe(true);
    expect(
      store.requiresStepUp({
        workspaceId: "workspace-2",
        role: "operator",
        action: "POST /agents"
      })
    ).toBe(false);
  });
});
