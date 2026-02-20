import type {
  AuditRetentionPolicyRecord,
  UpdateAuditRetentionPolicyRequest
} from "@clawos/shared-types";

function defaultPolicy(workspaceId: string): AuditRetentionPolicyRecord {
  return {
    workspaceId,
    mode: "limited",
    retentionDays: 30,
    updatedAtMs: 0
  };
}

export class InMemoryAuditRetentionPolicyStore {
  private readonly policies = new Map<string, AuditRetentionPolicyRecord>();

  getPolicy(workspaceId: string): AuditRetentionPolicyRecord {
    const existing = this.policies.get(workspaceId);
    if (existing) {
      return { ...existing };
    }

    const created = defaultPolicy(workspaceId);
    this.policies.set(workspaceId, created);
    return { ...created };
  }

  updatePolicy(
    workspaceId: string,
    input: UpdateAuditRetentionPolicyRequest,
    updatedByUserId: string
  ): AuditRetentionPolicyRecord {
    const current = this.getPolicy(workspaceId);

    const mode = input.mode ?? current.mode;
    const retentionDaysCandidate = input.retentionDays ?? current.retentionDays ?? 30;
    const retentionDays =
      mode === "limited" && typeof retentionDaysCandidate === "number"
        ? Math.max(1, Math.floor(retentionDaysCandidate))
        : undefined;

    const updated: AuditRetentionPolicyRecord = {
      workspaceId,
      mode,
      ...(mode === "limited" && typeof retentionDays === "number" ? { retentionDays } : {}),
      updatedAtMs: Date.now(),
      updatedByUserId
    };

    this.policies.set(workspaceId, updated);
    return { ...updated };
  }
}
