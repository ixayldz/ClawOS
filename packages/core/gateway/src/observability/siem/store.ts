import type { AuditRecord } from "@clawos/audit";
import type {
  SiemConfigRecord,
  SiemDeliveryRecord,
  UpdateSiemConfigRequest
} from "@clawos/shared-types";

const MAX_RECENT_DELIVERIES = 100;

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function defaultConfig(workspaceId: string): SiemConfigRecord {
  return {
    workspaceId,
    enabled: false,
    provider: "datadog",
    endpoint: "",
    updatedAtMs: 0
  };
}

export class InMemorySiemStore {
  private readonly configs = new Map<string, SiemConfigRecord>();
  private readonly deliveriesByWorkspace = new Map<string, SiemDeliveryRecord[]>();

  getConfig(workspaceId: string): SiemConfigRecord {
    const existing = this.configs.get(workspaceId);
    if (existing) {
      return { ...existing };
    }

    const created = defaultConfig(workspaceId);
    this.configs.set(workspaceId, created);
    return { ...created };
  }

  updateConfig(
    workspaceId: string,
    input: UpdateSiemConfigRequest,
    updatedByUserId: string
  ): SiemConfigRecord {
    const current = this.getConfig(workspaceId);
    const apiKeyRef = input.apiKey
      ? `vault://observability/siem/${workspaceId}/api-key`
      : current.apiKeyRef;
    const updated: SiemConfigRecord = {
      ...current,
      ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.endpoint !== undefined ? { endpoint: input.endpoint.trim() } : {}),
      ...(input.index !== undefined ? { index: input.index.trim() } : {}),
      ...(apiKeyRef ? { apiKeyRef } : {}),
      updatedAtMs: Date.now(),
      updatedByUserId
    };
    this.configs.set(workspaceId, updated);
    return { ...updated };
  }

  listRecentDeliveries(workspaceId: string, limit = 20): SiemDeliveryRecord[] {
    const deliveries = this.deliveriesByWorkspace.get(workspaceId) ?? [];
    return deliveries.slice(0, Math.max(1, Math.floor(limit))).map((delivery) => ({ ...delivery }));
  }

  dispatchAuditRecord(workspaceId: string, auditRecord: AuditRecord): SiemDeliveryRecord | null {
    const config = this.getConfig(workspaceId);
    if (!config.enabled) {
      return null;
    }

    const now = Date.now();
    const endpointLooksValid = config.endpoint.startsWith("http://") || config.endpoint.startsWith("https://");
    const delivery: SiemDeliveryRecord = {
      id: createId("siemdlv"),
      workspaceId,
      auditId: auditRecord.id,
      status: endpointLooksValid ? "delivered" : "failed",
      attempts: 1,
      createdAtMs: now,
      ...(endpointLooksValid
        ? { deliveredAtMs: now }
        : { lastError: "SIEM endpoint is not configured with a valid http(s) URL" })
    };

    const recent = this.deliveriesByWorkspace.get(workspaceId) ?? [];
    recent.unshift(delivery);
    if (recent.length > MAX_RECENT_DELIVERIES) {
      recent.length = MAX_RECENT_DELIVERIES;
    }
    this.deliveriesByWorkspace.set(workspaceId, recent);
    return { ...delivery };
  }
}
