import type {
  WorkspaceAgentConfigRecord,
  WorkspaceInviteRecord,
  WorkspaceInviteStatus,
  WorkspaceMemberRecord,
  WorkspaceRecord,
  WorkspaceRole
} from "@clawos/shared-types";
import postgres, { type Sql } from "postgres";

import { createTraceId } from "../utils/trace.js";

const DEFAULT_INVITE_TTL_MINUTES = 60 * 24;
const DEFAULT_WORKSPACE_NAME = "Default Workspace";

function membershipKey(workspaceId: string, userId: string): string {
  return `${workspaceId}:${userId}`;
}

function isAdminRole(role: WorkspaceRole): boolean {
  return role === "owner" || role === "admin";
}

export interface CreateWorkspaceInput {
  name: string;
  ownerUserId: string;
}

export interface CreateWorkspaceInviteInput {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  createdByUserId: string;
  ttlMinutes?: number;
}

export interface AcceptWorkspaceInviteInput {
  inviteId: string;
  userId: string;
  email: string;
}

export interface AcceptWorkspaceInviteResult {
  workspace: WorkspaceRecord;
  membership: WorkspaceMemberRecord;
  invite: WorkspaceInviteRecord;
}

export interface UpdateWorkspaceMemberRoleInput {
  workspaceId: string;
  targetUserId: string;
  role: WorkspaceRole;
  updatedByUserId: string;
}

export interface RemoveWorkspaceMemberInput {
  workspaceId: string;
  targetUserId: string;
  removedByUserId: string;
}

export class WorkspaceAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceAccessError";
  }
}

export interface WorkspaceStore {
  ensureWorkspace(workspaceId: string, ownerUserId?: string): Promise<WorkspaceRecord>;
  listByUser(userId: string): Promise<WorkspaceRecord[]>;
  getWorkspace(workspaceId: string): Promise<WorkspaceRecord | null>;
  createWorkspace(input: CreateWorkspaceInput): Promise<{
    workspace: WorkspaceRecord;
    membership: WorkspaceMemberRecord;
  }>;
  getMembership(workspaceId: string, userId: string): Promise<WorkspaceMemberRecord | null>;
  listMembers(workspaceId: string): Promise<WorkspaceMemberRecord[]>;
  createInvite(input: CreateWorkspaceInviteInput): Promise<WorkspaceInviteRecord>;
  getInvite(inviteId: string): Promise<WorkspaceInviteRecord | null>;
  acceptInvite(input: AcceptWorkspaceInviteInput): Promise<AcceptWorkspaceInviteResult>;
  getSharedAgentConfig(workspaceId: string): Promise<WorkspaceAgentConfigRecord>;
  updateSharedAgentConfig(
    workspaceId: string,
    updatedByUserId: string,
    config: Record<string, unknown>,
    expectedUpdatedAtMs?: number
  ): Promise<WorkspaceAgentConfigRecord>;
  updateMemberRole(input: UpdateWorkspaceMemberRoleInput): Promise<WorkspaceMemberRecord>;
  removeMember(input: RemoveWorkspaceMemberInput): Promise<boolean>;
}

function toMs(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function parseJsonRecord(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }

  return {};
}

function toWorkspaceRole(raw: string): WorkspaceRole {
  return raw === "owner" || raw === "admin" || raw === "operator" || raw === "viewer"
    ? raw
    : "viewer";
}

function toWorkspaceInviteStatus(raw: string): WorkspaceInviteStatus {
  return raw === "pending" || raw === "accepted" || raw === "expired" || raw === "revoked"
    ? raw
    : "pending";
}

type WorkspaceRow = {
  id: string;
  name: string;
  created_at_ms: string | number;
  updated_at_ms: string | number;
};

type WorkspaceMembershipRow = {
  workspace_id: string;
  user_id: string;
  role: string;
  created_at_ms: string | number;
  updated_at_ms: string | number;
};

type WorkspaceInviteRow = {
  id: string;
  workspace_id: string;
  email: string;
  role: string;
  status: string;
  created_at_ms: string | number;
  expires_at_ms: string | number;
  accepted_at_ms: string | number | null;
  accepted_by_user_id: string | null;
};

type WorkspaceAgentConfigRow = {
  workspace_id: string;
  config: string;
  updated_at_ms: string | number;
  updated_by_user_id: string | null;
};

function toWorkspaceRecord(row: WorkspaceRow): WorkspaceRecord {
  return {
    id: row.id,
    name: row.name,
    createdAtMs: toMs(row.created_at_ms),
    updatedAtMs: toMs(row.updated_at_ms)
  };
}

function toWorkspaceMembershipRecord(row: WorkspaceMembershipRow): WorkspaceMemberRecord {
  return {
    workspaceId: row.workspace_id,
    userId: row.user_id,
    role: toWorkspaceRole(row.role),
    createdAtMs: toMs(row.created_at_ms),
    updatedAtMs: toMs(row.updated_at_ms)
  };
}

function toWorkspaceInviteRecord(row: WorkspaceInviteRow): WorkspaceInviteRecord {
  const acceptedAtMs =
    row.accepted_at_ms !== null && row.accepted_at_ms !== undefined
      ? toMs(row.accepted_at_ms)
      : undefined;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    role: toWorkspaceRole(row.role),
    status: toWorkspaceInviteStatus(row.status),
    createdAtMs: toMs(row.created_at_ms),
    expiresAtMs: toMs(row.expires_at_ms),
    ...(typeof acceptedAtMs === "number" ? { acceptedAtMs } : {}),
    ...(row.accepted_by_user_id ? { acceptedByUserId: row.accepted_by_user_id } : {})
  };
}

function toWorkspaceAgentConfigRecord(row: WorkspaceAgentConfigRow): WorkspaceAgentConfigRecord {
  return {
    workspaceId: row.workspace_id,
    config: parseJsonRecord(row.config),
    updatedAtMs: toMs(row.updated_at_ms),
    ...(row.updated_by_user_id ? { updatedByUserId: row.updated_by_user_id } : {})
  };
}

export class InMemoryWorkspaceStore implements WorkspaceStore {
  private readonly workspaces = new Map<string, WorkspaceRecord>();
  private readonly memberships = new Map<string, WorkspaceMemberRecord>();
  private readonly invites = new Map<string, WorkspaceInviteRecord>();
  private readonly sharedAgentConfigs = new Map<string, WorkspaceAgentConfigRecord>();

  async ensureWorkspace(workspaceId: string, ownerUserId?: string): Promise<WorkspaceRecord> {
    const existing = this.workspaces.get(workspaceId);
    if (existing) {
      if (ownerUserId && !(await this.getMembership(workspaceId, ownerUserId))) {
        await this.addOrUpdateMembership(workspaceId, ownerUserId, "owner");
      }
      return existing;
    }

    const now = Date.now();
    const created: WorkspaceRecord = {
      id: workspaceId,
      name: DEFAULT_WORKSPACE_NAME,
      createdAtMs: now,
      updatedAtMs: now
    };
    this.workspaces.set(workspaceId, created);

    if (ownerUserId) {
      await this.addOrUpdateMembership(workspaceId, ownerUserId, "owner");
    }

    return created;
  }

  async listByUser(userId: string): Promise<WorkspaceRecord[]> {
    const workspaceIds = [...this.memberships.values()]
      .filter((membership) => membership.userId === userId)
      .map((membership) => membership.workspaceId);

    return workspaceIds
      .map((workspaceId) => this.workspaces.get(workspaceId))
      .filter((workspace): workspace is WorkspaceRecord => workspace !== undefined)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  async getWorkspace(workspaceId: string): Promise<WorkspaceRecord | null> {
    return this.workspaces.get(workspaceId) ?? null;
  }

  async createWorkspace(input: CreateWorkspaceInput): Promise<{
    workspace: WorkspaceRecord;
    membership: WorkspaceMemberRecord;
  }> {
    const now = Date.now();
    const workspace: WorkspaceRecord = {
      id: createTraceId(),
      name: input.name,
      createdAtMs: now,
      updatedAtMs: now
    };

    this.workspaces.set(workspace.id, workspace);
    const membership = await this.addOrUpdateMembership(workspace.id, input.ownerUserId, "owner");
    return { workspace, membership };
  }

  async getMembership(workspaceId: string, userId: string): Promise<WorkspaceMemberRecord | null> {
    return this.memberships.get(membershipKey(workspaceId, userId)) ?? null;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMemberRecord[]> {
    return [...this.memberships.values()]
      .filter((membership) => membership.workspaceId === workspaceId)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }

  async createInvite(input: CreateWorkspaceInviteInput): Promise<WorkspaceInviteRecord> {
    const workspace = this.workspaces.get(input.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const creatorMembership = await this.getMembership(input.workspaceId, input.createdByUserId);
    if (!creatorMembership || !isAdminRole(creatorMembership.role)) {
      throw new WorkspaceAccessError("Only owner/admin can create invites");
    }

    const ttlMinutes =
      typeof input.ttlMinutes === "number" && input.ttlMinutes > 0
        ? Math.floor(input.ttlMinutes)
        : DEFAULT_INVITE_TTL_MINUTES;
    const now = Date.now();
    const invite: WorkspaceInviteRecord = {
      id: createTraceId(),
      workspaceId: input.workspaceId,
      email: input.email.toLowerCase(),
      role: input.role,
      status: "pending",
      createdAtMs: now,
      expiresAtMs: now + ttlMinutes * 60_000
    };

    this.invites.set(invite.id, invite);
    return invite;
  }

  async getInvite(inviteId: string): Promise<WorkspaceInviteRecord | null> {
    this.expireInvites();
    return this.invites.get(inviteId) ?? null;
  }

  async acceptInvite(input: AcceptWorkspaceInviteInput): Promise<AcceptWorkspaceInviteResult> {
    this.expireInvites();
    const invite = this.invites.get(input.inviteId);
    if (!invite) {
      throw new WorkspaceAccessError("Invite not found");
    }

    if (invite.status !== "pending") {
      throw new WorkspaceAccessError("Invite is no longer pending");
    }

    if (invite.email !== input.email.toLowerCase()) {
      throw new WorkspaceAccessError("Invite email does not match");
    }

    const workspace = this.workspaces.get(invite.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const membership = await this.addOrUpdateMembership(invite.workspaceId, input.userId, invite.role);
    const acceptedAtMs = Date.now();
    const acceptedInvite: WorkspaceInviteRecord = {
      ...invite,
      status: "accepted",
      acceptedAtMs,
      acceptedByUserId: input.userId
    };
    this.invites.set(invite.id, acceptedInvite);

    return {
      workspace,
      membership,
      invite: acceptedInvite
    };
  }

  async getSharedAgentConfig(workspaceId: string): Promise<WorkspaceAgentConfigRecord> {
    const existing = this.sharedAgentConfigs.get(workspaceId);
    if (existing) {
      return {
        workspaceId: existing.workspaceId,
        config: { ...existing.config },
        updatedAtMs: existing.updatedAtMs,
        ...(existing.updatedByUserId ? { updatedByUserId: existing.updatedByUserId } : {})
      };
    }

    return {
      workspaceId,
      config: {},
      updatedAtMs: 0
    };
  }

  async updateSharedAgentConfig(
    workspaceId: string,
    updatedByUserId: string,
    config: Record<string, unknown>,
    expectedUpdatedAtMs?: number
  ): Promise<WorkspaceAgentConfigRecord> {
    const membership = await this.getMembership(workspaceId, updatedByUserId);
    if (!membership || !isAdminRole(membership.role)) {
      throw new WorkspaceAccessError("Only owner/admin can update shared agent config");
    }

    if (typeof expectedUpdatedAtMs === "number") {
      const current = await this.getSharedAgentConfig(workspaceId);
      if (current.updatedAtMs !== expectedUpdatedAtMs) {
        throw new WorkspaceAccessError("Shared agent config version mismatch");
      }
    }

    const now = Date.now();
    const next: WorkspaceAgentConfigRecord = {
      workspaceId,
      config: { ...config },
      updatedAtMs: now,
      updatedByUserId
    };
    this.sharedAgentConfigs.set(workspaceId, next);
    return next;
  }

  async updateMemberRole(input: UpdateWorkspaceMemberRoleInput): Promise<WorkspaceMemberRecord> {
    const workspace = this.workspaces.get(input.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const actor = await this.getMembership(input.workspaceId, input.updatedByUserId);
    if (!actor || !isAdminRole(actor.role)) {
      throw new WorkspaceAccessError("Only owner/admin can update member roles");
    }

    const target = await this.getMembership(input.workspaceId, input.targetUserId);
    if (!target) {
      throw new WorkspaceAccessError("Workspace member not found");
    }

    if (target.role === "owner" && actor.role !== "owner") {
      throw new WorkspaceAccessError("Only owner can change another owner role");
    }

    if (input.role === "owner" && actor.role !== "owner") {
      throw new WorkspaceAccessError("Only owner can assign owner role");
    }

    const ownerCount = (await this.listMembers(input.workspaceId)).filter(
      (membership) => membership.role === "owner"
    ).length;
    if (target.role === "owner" && input.role !== "owner" && ownerCount <= 1) {
      throw new WorkspaceAccessError("Workspace must always keep at least one owner");
    }

    return this.addOrUpdateMembership(input.workspaceId, input.targetUserId, input.role);
  }

  async removeMember(input: RemoveWorkspaceMemberInput): Promise<boolean> {
    const workspace = this.workspaces.get(input.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const actor = await this.getMembership(input.workspaceId, input.removedByUserId);
    if (!actor || !isAdminRole(actor.role)) {
      throw new WorkspaceAccessError("Only owner/admin can remove workspace members");
    }

    const target = await this.getMembership(input.workspaceId, input.targetUserId);
    if (!target) {
      throw new WorkspaceAccessError("Workspace member not found");
    }

    if (target.role === "owner" && actor.role !== "owner") {
      throw new WorkspaceAccessError("Only owner can remove an owner");
    }

    const ownerCount = (await this.listMembers(input.workspaceId)).filter(
      (membership) => membership.role === "owner"
    ).length;
    if (target.role === "owner" && ownerCount <= 1) {
      throw new WorkspaceAccessError("Workspace must always keep at least one owner");
    }

    const removed = this.memberships.delete(membershipKey(input.workspaceId, input.targetUserId));
    if (removed) {
      workspace.updatedAtMs = Date.now();
      this.workspaces.set(input.workspaceId, workspace);
    }

    return removed;
  }

  private async addOrUpdateMembership(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole
  ): Promise<WorkspaceMemberRecord> {
    const key = membershipKey(workspaceId, userId);
    const existing = this.memberships.get(key);
    const now = Date.now();
    const membership: WorkspaceMemberRecord = {
      workspaceId,
      userId,
      role,
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };

    this.memberships.set(key, membership);

    const workspace = this.workspaces.get(workspaceId);
    if (workspace) {
      workspace.updatedAtMs = now;
      this.workspaces.set(workspaceId, workspace);
    }

    return membership;
  }

  private expireInvites(): void {
    const now = Date.now();
    for (const [inviteId, invite] of this.invites.entries()) {
      if (invite.status === "pending" && invite.expiresAtMs <= now) {
        this.invites.set(inviteId, {
          ...invite,
          status: "expired"
        });
      }
    }
  }
}

export interface PostgresWorkspaceStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresWorkspaceStore implements WorkspaceStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly workspaceTable = "clawos_workspaces";
  private readonly membersTable = "clawos_workspace_members";
  private readonly invitesTable = "clawos_workspace_invites";
  private readonly configsTable = "clawos_workspace_agent_configs";

  constructor(options: PostgresWorkspaceStoreOptions) {
    if (options.sql) {
      this.sql = options.sql;
      this.ownsClient = false;
    } else if (options.connectionString) {
      this.sql = postgres(options.connectionString, {
        max: options.maxConnections ?? 2,
        onnotice: () => {}
      });
      this.ownsClient = true;
    } else {
      throw new Error("PostgresWorkspaceStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async ensureWorkspace(workspaceId: string, ownerUserId?: string): Promise<WorkspaceRecord> {
    await this.ensureInitialized();
    const existing = await this.getWorkspace(workspaceId);
    if (existing) {
      if (ownerUserId) {
        const membership = await this.getMembership(workspaceId, ownerUserId);
        if (!membership) {
          await this.addOrUpdateMembership(workspaceId, ownerUserId, "owner");
        }
      }
      return existing;
    }

    const now = Date.now();
    await this.sql`
      insert into ${this.sql(this.workspaceTable)} (
        id,
        name,
        created_at_ms,
        updated_at_ms
      )
      values (
        ${workspaceId},
        ${DEFAULT_WORKSPACE_NAME},
        ${now},
        ${now}
      )
      on conflict (id)
      do nothing
    `;

    const created = await this.getWorkspace(workspaceId);
    if (!created) {
      throw new Error("Failed to ensure workspace");
    }

    if (ownerUserId) {
      await this.addOrUpdateMembership(workspaceId, ownerUserId, "owner");
    }

    return created;
  }

  async listByUser(userId: string): Promise<WorkspaceRecord[]> {
    await this.ensureInitialized();
    const rows = await this.sql<WorkspaceRow[]>`
      select
        w.id,
        w.name,
        w.created_at_ms,
        w.updated_at_ms
      from ${this.sql(this.workspaceTable)} as w
      inner join ${this.sql(this.membersTable)} as m
        on m.workspace_id = w.id
      where m.user_id = ${userId}
      order by w.updated_at_ms desc
    `;
    return rows.map((row) => toWorkspaceRecord(row));
  }

  async getWorkspace(workspaceId: string): Promise<WorkspaceRecord | null> {
    await this.ensureInitialized();
    const rows = await this.sql<WorkspaceRow[]>`
      select
        id,
        name,
        created_at_ms,
        updated_at_ms
      from ${this.sql(this.workspaceTable)}
      where id = ${workspaceId}
      limit 1
    `;
    const row = rows[0];
    return row ? toWorkspaceRecord(row) : null;
  }

  async createWorkspace(input: CreateWorkspaceInput): Promise<{
    workspace: WorkspaceRecord;
    membership: WorkspaceMemberRecord;
  }> {
    await this.ensureInitialized();
    const now = Date.now();
    const workspace: WorkspaceRecord = {
      id: createTraceId(),
      name: input.name,
      createdAtMs: now,
      updatedAtMs: now
    };
    await this.sql`
      insert into ${this.sql(this.workspaceTable)} (
        id,
        name,
        created_at_ms,
        updated_at_ms
      )
      values (
        ${workspace.id},
        ${workspace.name},
        ${workspace.createdAtMs},
        ${workspace.updatedAtMs}
      )
    `;
    const membership = await this.addOrUpdateMembership(workspace.id, input.ownerUserId, "owner");
    return { workspace, membership };
  }

  async getMembership(workspaceId: string, userId: string): Promise<WorkspaceMemberRecord | null> {
    await this.ensureInitialized();
    const rows = await this.sql<WorkspaceMembershipRow[]>`
      select
        workspace_id,
        user_id,
        role,
        created_at_ms,
        updated_at_ms
      from ${this.sql(this.membersTable)}
      where workspace_id = ${workspaceId} and user_id = ${userId}
      limit 1
    `;
    const row = rows[0];
    return row ? toWorkspaceMembershipRecord(row) : null;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMemberRecord[]> {
    await this.ensureInitialized();
    const rows = await this.sql<WorkspaceMembershipRow[]>`
      select
        workspace_id,
        user_id,
        role,
        created_at_ms,
        updated_at_ms
      from ${this.sql(this.membersTable)}
      where workspace_id = ${workspaceId}
      order by created_at_ms asc
    `;
    return rows.map((row) => toWorkspaceMembershipRecord(row));
  }

  async createInvite(input: CreateWorkspaceInviteInput): Promise<WorkspaceInviteRecord> {
    await this.ensureInitialized();
    const workspace = await this.getWorkspace(input.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const creatorMembership = await this.getMembership(input.workspaceId, input.createdByUserId);
    if (!creatorMembership || !isAdminRole(creatorMembership.role)) {
      throw new WorkspaceAccessError("Only owner/admin can create invites");
    }

    const ttlMinutes =
      typeof input.ttlMinutes === "number" && input.ttlMinutes > 0
        ? Math.floor(input.ttlMinutes)
        : DEFAULT_INVITE_TTL_MINUTES;
    const now = Date.now();
    const invite: WorkspaceInviteRecord = {
      id: createTraceId(),
      workspaceId: input.workspaceId,
      email: input.email.toLowerCase(),
      role: input.role,
      status: "pending",
      createdAtMs: now,
      expiresAtMs: now + ttlMinutes * 60_000
    };

    await this.sql`
      insert into ${this.sql(this.invitesTable)} (
        id,
        workspace_id,
        email,
        role,
        status,
        created_at_ms,
        expires_at_ms,
        accepted_at_ms,
        accepted_by_user_id
      )
      values (
        ${invite.id},
        ${invite.workspaceId},
        ${invite.email},
        ${invite.role},
        ${invite.status},
        ${invite.createdAtMs},
        ${invite.expiresAtMs},
        ${null},
        ${null}
      )
    `;

    return invite;
  }

  async getInvite(inviteId: string): Promise<WorkspaceInviteRecord | null> {
    await this.ensureInitialized();
    await this.expireInvites();
    const rows = await this.sql<WorkspaceInviteRow[]>`
      select
        id,
        workspace_id,
        email,
        role,
        status,
        created_at_ms,
        expires_at_ms,
        accepted_at_ms,
        accepted_by_user_id
      from ${this.sql(this.invitesTable)}
      where id = ${inviteId}
      limit 1
    `;
    const row = rows[0];
    return row ? toWorkspaceInviteRecord(row) : null;
  }

  async acceptInvite(input: AcceptWorkspaceInviteInput): Promise<AcceptWorkspaceInviteResult> {
    await this.ensureInitialized();
    await this.expireInvites();
    const invite = await this.getInvite(input.inviteId);
    if (!invite) {
      throw new WorkspaceAccessError("Invite not found");
    }

    if (invite.status !== "pending") {
      throw new WorkspaceAccessError("Invite is no longer pending");
    }

    if (invite.email !== input.email.toLowerCase()) {
      throw new WorkspaceAccessError("Invite email does not match");
    }

    const workspace = await this.getWorkspace(invite.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const membership = await this.addOrUpdateMembership(invite.workspaceId, input.userId, invite.role);
    const acceptedAtMs = Date.now();
    await this.sql`
      update ${this.sql(this.invitesTable)}
      set
        status = ${"accepted"},
        accepted_at_ms = ${acceptedAtMs},
        accepted_by_user_id = ${input.userId}
      where id = ${invite.id}
    `;

    return {
      workspace,
      membership,
      invite: {
        ...invite,
        status: "accepted",
        acceptedAtMs,
        acceptedByUserId: input.userId
      }
    };
  }

  async getSharedAgentConfig(workspaceId: string): Promise<WorkspaceAgentConfigRecord> {
    await this.ensureInitialized();
    const rows = await this.sql<WorkspaceAgentConfigRow[]>`
      select
        workspace_id,
        config,
        updated_at_ms,
        updated_by_user_id
      from ${this.sql(this.configsTable)}
      where workspace_id = ${workspaceId}
      limit 1
    `;
    const row = rows[0];
    if (!row) {
      return {
        workspaceId,
        config: {},
        updatedAtMs: 0
      };
    }

    return toWorkspaceAgentConfigRecord(row);
  }

  async updateSharedAgentConfig(
    workspaceId: string,
    updatedByUserId: string,
    config: Record<string, unknown>,
    expectedUpdatedAtMs?: number
  ): Promise<WorkspaceAgentConfigRecord> {
    await this.ensureInitialized();
    const membership = await this.getMembership(workspaceId, updatedByUserId);
    if (!membership || !isAdminRole(membership.role)) {
      throw new WorkspaceAccessError("Only owner/admin can update shared agent config");
    }

    if (typeof expectedUpdatedAtMs === "number") {
      const current = await this.getSharedAgentConfig(workspaceId);
      if (current.updatedAtMs !== expectedUpdatedAtMs) {
        throw new WorkspaceAccessError("Shared agent config version mismatch");
      }
    }

    const now = Date.now();
    const next: WorkspaceAgentConfigRecord = {
      workspaceId,
      config: { ...config },
      updatedAtMs: now,
      updatedByUserId
    };
    await this.sql`
      insert into ${this.sql(this.configsTable)} (
        workspace_id,
        config,
        updated_at_ms,
        updated_by_user_id
      )
      values (
        ${next.workspaceId},
        ${JSON.stringify(next.config)},
        ${next.updatedAtMs},
        ${next.updatedByUserId ?? null}
      )
      on conflict (workspace_id)
      do update set
        config = excluded.config,
        updated_at_ms = excluded.updated_at_ms,
        updated_by_user_id = excluded.updated_by_user_id
    `;

    return next;
  }

  async updateMemberRole(input: UpdateWorkspaceMemberRoleInput): Promise<WorkspaceMemberRecord> {
    await this.ensureInitialized();
    const workspace = await this.getWorkspace(input.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const actor = await this.getMembership(input.workspaceId, input.updatedByUserId);
    if (!actor || !isAdminRole(actor.role)) {
      throw new WorkspaceAccessError("Only owner/admin can update member roles");
    }

    const target = await this.getMembership(input.workspaceId, input.targetUserId);
    if (!target) {
      throw new WorkspaceAccessError("Workspace member not found");
    }

    if (target.role === "owner" && actor.role !== "owner") {
      throw new WorkspaceAccessError("Only owner can change another owner role");
    }

    if (input.role === "owner" && actor.role !== "owner") {
      throw new WorkspaceAccessError("Only owner can assign owner role");
    }

    const ownerCount = (await this.listMembers(input.workspaceId)).filter(
      (membership) => membership.role === "owner"
    ).length;
    if (target.role === "owner" && input.role !== "owner" && ownerCount <= 1) {
      throw new WorkspaceAccessError("Workspace must always keep at least one owner");
    }

    return this.addOrUpdateMembership(input.workspaceId, input.targetUserId, input.role);
  }

  async removeMember(input: RemoveWorkspaceMemberInput): Promise<boolean> {
    await this.ensureInitialized();
    const workspace = await this.getWorkspace(input.workspaceId);
    if (!workspace) {
      throw new WorkspaceAccessError("Workspace not found");
    }

    const actor = await this.getMembership(input.workspaceId, input.removedByUserId);
    if (!actor || !isAdminRole(actor.role)) {
      throw new WorkspaceAccessError("Only owner/admin can remove workspace members");
    }

    const target = await this.getMembership(input.workspaceId, input.targetUserId);
    if (!target) {
      throw new WorkspaceAccessError("Workspace member not found");
    }

    if (target.role === "owner" && actor.role !== "owner") {
      throw new WorkspaceAccessError("Only owner can remove an owner");
    }

    const ownerCount = (await this.listMembers(input.workspaceId)).filter(
      (membership) => membership.role === "owner"
    ).length;
    if (target.role === "owner" && ownerCount <= 1) {
      throw new WorkspaceAccessError("Workspace must always keep at least one owner");
    }

    const result = await this.sql`
      delete from ${this.sql(this.membersTable)}
      where workspace_id = ${input.workspaceId} and user_id = ${input.targetUserId}
    `;
    const removed = Number(result.count ?? 0) > 0;
    if (removed) {
      const now = Date.now();
      await this.sql`
        update ${this.sql(this.workspaceTable)}
        set updated_at_ms = ${now}
        where id = ${input.workspaceId}
      `;
    }

    return removed;
  }

  async close(): Promise<void> {
    if (!this.ownsClient) {
      return;
    }

    await this.sql.end({ timeout: 5 });
  }

  private async addOrUpdateMembership(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole
  ): Promise<WorkspaceMemberRecord> {
    const existing = await this.getMembership(workspaceId, userId);
    const now = Date.now();
    const membership: WorkspaceMemberRecord = {
      workspaceId,
      userId,
      role,
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };

    await this.sql`
      insert into ${this.sql(this.membersTable)} (
        workspace_id,
        user_id,
        role,
        created_at_ms,
        updated_at_ms
      )
      values (
        ${membership.workspaceId},
        ${membership.userId},
        ${membership.role},
        ${membership.createdAtMs},
        ${membership.updatedAtMs}
      )
      on conflict (workspace_id, user_id)
      do update set
        role = excluded.role,
        updated_at_ms = excluded.updated_at_ms
    `;

    await this.sql`
      update ${this.sql(this.workspaceTable)}
      set updated_at_ms = ${now}
      where id = ${workspaceId}
    `;

    return membership;
  }

  private async expireInvites(): Promise<void> {
    const now = Date.now();
    await this.sql`
      update ${this.sql(this.invitesTable)}
      set status = ${"expired"}
      where status = ${"pending"} and expires_at_ms <= ${now}
    `;
  }

  private async ensureInitialized(): Promise<void> {
    await this.initializePromise;
  }

  private async initialize(): Promise<void> {
    await this.sql`
      create table if not exists ${this.sql(this.workspaceTable)} (
        id text primary key,
        name text not null,
        created_at_ms bigint not null,
        updated_at_ms bigint not null
      )
    `;

    await this.sql`
      create table if not exists ${this.sql(this.membersTable)} (
        workspace_id text not null,
        user_id text not null,
        role text not null,
        created_at_ms bigint not null,
        updated_at_ms bigint not null,
        primary key (workspace_id, user_id)
      )
    `;

    await this.sql`
      create table if not exists ${this.sql(this.invitesTable)} (
        id text primary key,
        workspace_id text not null,
        email text not null,
        role text not null,
        status text not null,
        created_at_ms bigint not null,
        expires_at_ms bigint not null,
        accepted_at_ms bigint,
        accepted_by_user_id text
      )
    `;

    await this.sql`
      create table if not exists ${this.sql(this.configsTable)} (
        workspace_id text primary key,
        config text not null,
        updated_at_ms bigint not null,
        updated_by_user_id text
      )
    `;

    await this.sql`
      create index if not exists clawos_workspace_members_user_workspace_idx
      on ${this.sql(this.membersTable)} (user_id, workspace_id)
    `;

    await this.sql`
      create index if not exists clawos_workspace_invites_workspace_status_created_idx
      on ${this.sql(this.invitesTable)} (workspace_id, status, created_at_ms)
    `;
  }
}
