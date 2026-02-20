import type {
  CreateOtaNodeReportRequest,
  CreateOtaReleaseRequest,
  OtaChannel,
  OtaNodeReportRecord,
  OtaReleaseRecord
} from "@clawos/shared-types";

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

interface WorkspaceOtaState {
  releases: OtaReleaseRecord[];
  reports: OtaNodeReportRecord[];
}

function cloneRelease(release: OtaReleaseRecord): OtaReleaseRecord {
  return { ...release };
}

function cloneReport(report: OtaNodeReportRecord): OtaNodeReportRecord {
  return { ...report };
}

export class InMemoryEdgeOtaStore {
  private readonly byWorkspace = new Map<string, WorkspaceOtaState>();

  createRelease(
    workspaceId: string,
    createdByUserId: string,
    input: CreateOtaReleaseRequest
  ): OtaReleaseRecord {
    const workspace = this.ensureWorkspace(workspaceId);
    const record: OtaReleaseRecord = {
      id: createId("otar"),
      channel: input.channel,
      version: input.version,
      artifactUrl: input.artifactUrl,
      manifestSignature: input.manifestSignature,
      checksum: input.checksum,
      ...(input.notes ? { notes: input.notes } : {}),
      createdAtMs: Date.now(),
      createdByUserId
    };
    workspace.releases.push(record);
    workspace.releases.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return cloneRelease(record);
  }

  listReleases(workspaceId: string, channel?: OtaChannel): OtaReleaseRecord[] {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return [];
    }

    return workspace.releases
      .filter((release) => (channel ? release.channel === channel : true))
      .map((release) => cloneRelease(release));
  }

  latestRelease(workspaceId: string, channel: OtaChannel): OtaReleaseRecord | null {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return null;
    }

    const found = workspace.releases.find((release) => release.channel === channel);
    return found ? cloneRelease(found) : null;
  }

  createReport(
    workspaceId: string,
    nodeId: string,
    input: CreateOtaNodeReportRequest
  ): OtaNodeReportRecord {
    const workspace = this.ensureWorkspace(workspaceId);
    const record: OtaNodeReportRecord = {
      id: createId("otarpt"),
      nodeId,
      releaseId: input.releaseId,
      status: input.status,
      ...(input.message ? { message: input.message } : {}),
      createdAtMs: Date.now()
    };
    workspace.reports.push(record);
    workspace.reports.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return cloneReport(record);
  }

  listReports(workspaceId: string, nodeId?: string): OtaNodeReportRecord[] {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return [];
    }

    return workspace.reports
      .filter((report) => (nodeId ? report.nodeId === nodeId : true))
      .map((report) => cloneReport(report));
  }

  private ensureWorkspace(workspaceId: string): WorkspaceOtaState {
    const current = this.byWorkspace.get(workspaceId);
    if (current) {
      return current;
    }

    const created: WorkspaceOtaState = {
      releases: [],
      reports: []
    };
    this.byWorkspace.set(workspaceId, created);
    return created;
  }
}
