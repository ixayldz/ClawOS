import type { PolicyRequest, PolicyRule, PolicyRuleResult } from "../types.js";

function ruleResult(action: PolicyRuleResult["action"], reason: string): PolicyRuleResult {
  return { action, reason };
}

function isPaymentTool(toolName: string): boolean {
  return toolName.startsWith("payment.");
}

export const defaultPolicyRules: PolicyRule[] = [
  {
    id: "RULE-001",
    priority: 10,
    evaluate: (request: PolicyRequest) => {
      if (request.channel === "webchat" && request.toolName === "browser.form_submit") {
        return ruleResult("require_approval", "Form submission from webchat requires approval");
      }
      return null;
    }
  },
  {
    id: "RULE-010",
    priority: 20,
    evaluate: (request: PolicyRequest) => {
      if (isPaymentTool(request.toolName)) {
        return ruleResult("require_approval", "Payment tool usage requires approval");
      }
      return null;
    }
  },
  {
    id: "RULE-020",
    priority: 30,
    evaluate: (request: PolicyRequest) => {
      const isPii = request.signals?.dataClass === "pii";
      const externalModel = request.targetDomain && !request.targetDomain.endsWith(".internal");
      if (isPii && externalModel) {
        return ruleResult("deny", "PII cannot be sent to non-internal targets");
      }
      return null;
    }
  },
  {
    id: "RULE-030",
    priority: 40,
    evaluate: (request: PolicyRequest) => {
      if (request.role === "viewer") {
        return ruleResult("deny", "Viewer role is denied for all tools");
      }
      return null;
    }
  },
  {
    id: "RULE-040",
    priority: 50,
    evaluate: (request: PolicyRequest) => {
      if (request.signals?.outsideBusinessHours && request.destructive) {
        return ruleResult("require_approval", "Destructive actions outside business hours need approval");
      }
      return null;
    }
  },
  {
    id: "RULE-050",
    priority: 60,
    evaluate: (request: PolicyRequest) => {
      if ((request.signals?.injectionScore ?? 0) > 0.8) {
        return ruleResult("deny", "Injection score threshold exceeded");
      }
      return null;
    }
  },
  {
    id: "RULE-060",
    priority: 70,
    evaluate: (request: PolicyRequest) => {
      if ((request.signals?.budgetUsagePercent ?? 0) > 100) {
        return ruleResult("require_approval", "Budget usage exceeded threshold");
      }
      return null;
    }
  },
  {
    id: "RULE-070",
    priority: 80,
    evaluate: (request: PolicyRequest) => {
      const trust = request.signals?.skillTrustScore;
      if (typeof trust === "number" && trust < 3) {
        return ruleResult("require_approval", "Low trust score requires approval");
      }
      return null;
    }
  },
  {
    id: "RULE-080",
    priority: 90,
    evaluate: (request: PolicyRequest) => {
      if ((request.signals?.requestRatePerMinute ?? 0) > 30) {
        return ruleResult("deny", "Request rate exceeded 30/min");
      }
      return null;
    }
  },
  {
    id: "RULE-090",
    priority: 100,
    evaluate: (request: PolicyRequest) => {
      if (request.destructive && request.role !== "owner") {
        return ruleResult("require_approval", "Destructive tool requires owner or approval");
      }
      return null;
    }
  },
  {
    id: "RULE-100",
    priority: 110,
    evaluate: (request: PolicyRequest) => {
      if (request.toolName.startsWith("experimental.")) {
        return ruleResult("deny", "Experimental tools are disabled by default");
      }
      return null;
    }
  }
];

