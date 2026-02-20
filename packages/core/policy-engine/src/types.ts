import type { Channel, Role } from "@clawos/shared-types";

export type PolicyAction = "allow" | "deny" | "require_approval";
export type PolicyRuleAction = Exclude<PolicyAction, "allow">;

export type DataClass = "public" | "internal" | "confidential" | "pii";

export interface PermissionManifest {
  allowedTools: string[];
  domains?: string[];
  paths?: string[];
  limits?: {
    timeoutMs?: number;
    maxMemoryMb?: number;
    maxCpuMs?: number;
  };
  networkPolicy?: {
    allowlist?: string[];
    denylist?: string[];
  };
}

export interface PolicySignals {
  injectionScore?: number;
  outsideBusinessHours?: boolean;
  budgetUsagePercent?: number;
  skillTrustScore?: number;
  requestRatePerMinute?: number;
  dataClass?: DataClass;
}

export interface PolicyRequest {
  userId: string;
  role: Role;
  channel: Channel;
  toolName: string;
  destructive?: boolean;
  targetDomain?: string;
  signals?: PolicySignals;
}

export interface PolicyDecision {
  action: PolicyAction;
  reason: string;
  matchedRuleIds: string[];
  riskScore: number;
  manifest?: PermissionManifest;
}

export interface PolicyRuleResult {
  action: PolicyRuleAction;
  reason: string;
}

export interface PolicyRule {
  id: string;
  priority: number;
  evaluate: (request: PolicyRequest) => PolicyRuleResult | null;
}

