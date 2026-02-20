import type { PolicyDecision, PolicyRequest } from "./types.js";

export function evaluateABAC(request: PolicyRequest): PolicyDecision | null {
  const injectionScore = request.signals?.injectionScore ?? 0;
  if (injectionScore > 0.8) {
    return {
      action: "deny",
      reason: `Prompt injection score too high (${injectionScore.toFixed(2)})`,
      matchedRuleIds: ["ABAC-INJECTION-DENY"],
      riskScore: 1
    };
  }

  const isPii = request.signals?.dataClass === "pii";
  const hasExternalDomain =
    typeof request.targetDomain === "string" &&
    request.targetDomain.length > 0 &&
    !request.targetDomain.endsWith(".internal");

  if (isPii && hasExternalDomain) {
    return {
      action: "deny",
      reason: "PII data requests cannot target non-internal domains",
      matchedRuleIds: ["ABAC-PII-DOMAIN-DENY"],
      riskScore: 1
    };
  }

  return null;
}

