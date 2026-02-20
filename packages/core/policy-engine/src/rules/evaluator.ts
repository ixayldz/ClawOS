import type { PolicyRequest, PolicyRule, PolicyRuleAction } from "../types.js";

export interface EvaluatedRulesResult {
  action: PolicyRuleAction | "allow";
  reason: string;
  matchedRuleIds: string[];
}

export function evaluateRules(rules: PolicyRule[], request: PolicyRequest): EvaluatedRulesResult {
  const matchedRuleIds: string[] = [];
  let pendingReason: string | null = null;

  for (const rule of rules) {
    const result = rule.evaluate(request);
    if (!result) {
      continue;
    }

    matchedRuleIds.push(rule.id);

    if (result.action === "deny") {
      return {
        action: "deny",
        reason: result.reason,
        matchedRuleIds
      };
    }

    if (result.action === "require_approval" && !pendingReason) {
      pendingReason = result.reason;
    }
  }

  if (pendingReason) {
    return {
      action: "require_approval",
      reason: pendingReason,
      matchedRuleIds
    };
  }

  return {
    action: "allow",
    reason: "No blocking rule matched",
    matchedRuleIds
  };
}

