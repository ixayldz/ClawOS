import { evaluateABAC } from "./abac.js";
import { evaluateRBAC } from "./rbac.js";
import { DEFAULT_APPROVAL_THRESHOLD, calculateRiskScore } from "./risk/scorer.js";
import { evaluateRules } from "./rules/evaluator.js";
import { PolicyRuleLoader } from "./rules/loader.js";
import type { PermissionManifest, PolicyDecision, PolicyRequest, PolicyRule } from "./types.js";

export interface PolicyEngineOptions {
  customRules?: PolicyRule[];
  approvalThreshold?: number;
}

export class PolicyEngine {
  private readonly rules: PolicyRule[];
  private readonly approvalThreshold: number;

  constructor(options: PolicyEngineOptions = {}) {
    this.rules = new PolicyRuleLoader(options.customRules ?? []).load();
    this.approvalThreshold = options.approvalThreshold ?? DEFAULT_APPROVAL_THRESHOLD;
  }

  evaluate(request: PolicyRequest): PolicyDecision {
    const riskScore = calculateRiskScore(request);

    const rbacDecision = evaluateRBAC(request);
    if (rbacDecision) {
      return {
        ...rbacDecision,
        riskScore
      };
    }

    const rulesDecision = evaluateRules(this.rules, request);
    if (rulesDecision.action !== "allow") {
      return {
        action: rulesDecision.action,
        reason: rulesDecision.reason,
        matchedRuleIds: rulesDecision.matchedRuleIds,
        riskScore
      };
    }

    const abacDecision = evaluateABAC(request);
    if (abacDecision) {
      return {
        ...abacDecision,
        riskScore
      };
    }

    if (riskScore >= this.approvalThreshold) {
      return {
        action: "require_approval",
        reason: `Risk score ${riskScore.toFixed(2)} is above threshold`,
        matchedRuleIds: rulesDecision.matchedRuleIds,
        riskScore
      };
    }

    return {
      action: "allow",
      reason: "Policy checks passed",
      matchedRuleIds: rulesDecision.matchedRuleIds,
      riskScore,
      manifest: this.buildManifest(request)
    };
  }

  private buildManifest(request: PolicyRequest): PermissionManifest {
    const timeoutMs = request.destructive ? 5000 : 3000;

    return {
      allowedTools: [request.toolName],
      ...(request.targetDomain ? { domains: [request.targetDomain] } : {}),
      limits: {
        timeoutMs,
        maxMemoryMb: 256,
        maxCpuMs: 5000
      },
      ...(request.targetDomain
        ? {
            networkPolicy: {
              allowlist: [request.targetDomain]
            }
          }
        : {})
    };
  }
}
