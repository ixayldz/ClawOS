import type { PolicyDecision, PolicyRequest } from "./types.js";

export function evaluateRBAC(request: PolicyRequest): PolicyDecision | null {
  if (request.role === "viewer") {
    return {
      action: "deny",
      reason: "Viewer role cannot execute tools",
      matchedRuleIds: ["RBAC-VIEWER-DENY"],
      riskScore: 1
    };
  }

  return null;
}

