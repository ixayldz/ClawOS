import type {
  EdgeHeartbeatRequest,
  EdgeNodeRecord,
  EdgeNodeStatus,
  RegisterEdgeNodeRequest
} from "@clawos/shared-types";

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function normalizeString(value: string | undefined, fallback: string): string {
  if (!value || value.trim().length === 0) {
    return fallback;
  }
  return value.trim();
}

function normalizeCapabilities(value: string[] | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return Array.from(
    new Set(
      value
        .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
        .filter((entry) => entry.length > 0)
    )
  );
}

function cloneNode(node: EdgeNodeRecord): EdgeNodeRecord {
  return {
    ...node,
    capabilities: [...node.capabilities],
    ...(node.labels ? { labels: { ...node.labels } } : {}),
    ...(node.metrics ? { metrics: { ...node.metrics } } : {})
  };
}

type WorkspaceNodes = Map<string, EdgeNodeRecord>;

export class InMemoryEdgeNodeStore {
  private readonly byWorkspace = new Map<string, WorkspaceNodes>();

  register(workspaceId: string, input: RegisterEdgeNodeRequest): EdgeNodeRecord {
    const workspaceNodes = this.ensureWorkspace(workspaceId);
    const id = normalizeString(input.id, createId("edge"));
    const now = Date.now();
    const existing = workspaceNodes.get(id);
    const status: EdgeNodeStatus = "online";
    const capabilities = normalizeCapabilities(input.capabilities);

    const node: EdgeNodeRecord = {
      id,
      name: normalizeString(input.name, id),
      platform: normalizeString(input.platform, process.platform),
      arch: normalizeString(input.arch, process.arch),
      status,
      capabilities,
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now,
      lastHeartbeatAtMs: now,
      ...(input.version ? { version: input.version } : existing?.version ? { version: existing.version } : {}),
      ...(input.labels
        ? { labels: { ...input.labels } }
        : existing?.labels
          ? { labels: { ...existing.labels } }
          : {})
    };

    workspaceNodes.set(id, node);
    return cloneNode(node);
  }

  list(workspaceId: string, status?: EdgeNodeStatus): EdgeNodeRecord[] {
    const workspaceNodes = this.byWorkspace.get(workspaceId);
    if (!workspaceNodes) {
      return [];
    }

    const records = [...workspaceNodes.values()]
      .filter((node) => (status ? node.status === status : true))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .map((node) => cloneNode(node));
    return records;
  }

  heartbeat(workspaceId: string, nodeId: string, input: EdgeHeartbeatRequest): EdgeNodeRecord | null {
    const workspaceNodes = this.byWorkspace.get(workspaceId);
    if (!workspaceNodes) {
      return null;
    }

    const current = workspaceNodes.get(nodeId);
    if (!current) {
      return null;
    }

    const now = Date.now();
    const updated: EdgeNodeRecord = {
      ...current,
      status: "online",
      updatedAtMs: now,
      lastHeartbeatAtMs: now,
      ...(input.version !== undefined ? { version: input.version } : {}),
      ...(input.capabilities !== undefined
        ? { capabilities: normalizeCapabilities(input.capabilities) }
        : {}),
      ...(input.metrics !== undefined ? { metrics: { ...input.metrics } } : {})
    };

    workspaceNodes.set(nodeId, updated);
    return cloneNode(updated);
  }

  drain(workspaceId: string, nodeId: string): EdgeNodeRecord | null {
    const workspaceNodes = this.byWorkspace.get(workspaceId);
    if (!workspaceNodes) {
      return null;
    }

    const current = workspaceNodes.get(nodeId);
    if (!current) {
      return null;
    }

    const updated: EdgeNodeRecord = {
      ...current,
      status: "draining",
      updatedAtMs: Date.now()
    };
    workspaceNodes.set(nodeId, updated);
    return cloneNode(updated);
  }

  private ensureWorkspace(workspaceId: string): WorkspaceNodes {
    const existing = this.byWorkspace.get(workspaceId);
    if (existing) {
      return existing;
    }

    const created: WorkspaceNodes = new Map();
    this.byWorkspace.set(workspaceId, created);
    return created;
  }
}
