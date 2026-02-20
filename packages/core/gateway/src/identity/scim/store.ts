import { createHash, randomBytes } from "node:crypto";

import type {
  CreateScimTokenRequest,
  CreateScimTokenResponse,
  Role,
  ScimGroupRecord,
  ScimGroupRoleMappingRecord,
  ScimTokenRecord,
  ScimUserRecord,
  UpsertScimGroupRoleMappingRequest
} from "@clawos/shared-types";

interface ScimTokenInternal extends ScimTokenRecord {
  tokenHash: string;
}

interface ScimUserInput {
  id?: string;
  userName: string;
  displayName?: string;
  active?: boolean;
  role?: Role;
  emails?: string[];
  externalId?: string;
  groups?: string[];
}

interface ScimGroupInput {
  id?: string;
  displayName: string;
  externalId?: string;
  memberUserIds?: string[];
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeRole(role: unknown, fallback: Role): Role {
  if (role === "owner" || role === "admin" || role === "operator" || role === "viewer") {
    return role;
  }

  return fallback;
}

function normalizeEmails(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .map((entry) => (typeof entry === "string" ? entry.trim().toLowerCase() : ""))
    .filter((entry) => entry.length > 0);
}

function sanitizeGroupName(input: string): string {
  return input.trim().toLowerCase();
}

export interface ScimTokenVerificationResult {
  workspaceId: string;
  tokenRecord: ScimTokenRecord;
}

export class InMemoryScimStore {
  private readonly tokensByWorkspace = new Map<string, Map<string, ScimTokenInternal>>();
  private readonly usersByWorkspace = new Map<string, Map<string, ScimUserRecord>>();
  private readonly groupsByWorkspace = new Map<string, Map<string, ScimGroupRecord>>();
  private readonly mappingsByWorkspace = new Map<string, Map<string, ScimGroupRoleMappingRecord>>();

  createToken(workspaceId: string, input: CreateScimTokenRequest): CreateScimTokenResponse {
    const now = Date.now();
    const rawToken = `scim_${randomBytes(24).toString("base64url")}`;
    const record: ScimTokenInternal = {
      id: createId("scimtok"),
      workspaceId,
      name: input.name.trim(),
      createdAtMs: now,
      ...(typeof input.ttlDays === "number" && input.ttlDays > 0
        ? { expiresAtMs: now + Math.floor(input.ttlDays) * 24 * 60 * 60 * 1000 }
        : {}),
      tokenHash: hashToken(rawToken)
    };
    const workspaceTokens = this.tokensByWorkspace.get(workspaceId) ?? new Map<string, ScimTokenInternal>();
    workspaceTokens.set(record.id, record);
    this.tokensByWorkspace.set(workspaceId, workspaceTokens);

    return {
      token: rawToken,
      record: this.toPublicTokenRecord(record)
    };
  }

  listTokens(workspaceId: string): ScimTokenRecord[] {
    const workspaceTokens = this.tokensByWorkspace.get(workspaceId);
    if (!workspaceTokens) {
      return [];
    }

    return [...workspaceTokens.values()]
      .map((token) => this.toPublicTokenRecord(token))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  revokeToken(workspaceId: string, tokenId: string): boolean {
    const workspaceTokens = this.tokensByWorkspace.get(workspaceId);
    if (!workspaceTokens) {
      return false;
    }

    const current = workspaceTokens.get(tokenId);
    if (!current) {
      return false;
    }

    workspaceTokens.set(tokenId, {
      ...current,
      revokedAtMs: Date.now()
    });
    return true;
  }

  verifyBearerToken(rawToken: string): ScimTokenVerificationResult | null {
    const tokenHash = hashToken(rawToken);
    const now = Date.now();
    for (const [workspaceId, tokens] of this.tokensByWorkspace.entries()) {
      for (const token of tokens.values()) {
        if (token.tokenHash !== tokenHash) {
          continue;
        }
        if (token.revokedAtMs) {
          return null;
        }
        if (typeof token.expiresAtMs === "number" && token.expiresAtMs <= now) {
          return null;
        }

        const updatedToken = {
          ...token,
          lastUsedAtMs: now
        };
        tokens.set(token.id, updatedToken);
        return {
          workspaceId,
          tokenRecord: this.toPublicTokenRecord(updatedToken)
        };
      }
    }

    return null;
  }

  listUsers(workspaceId: string): ScimUserRecord[] {
    const users = this.usersByWorkspace.get(workspaceId);
    if (!users) {
      return [];
    }

    return [...users.values()].sort((a, b) => a.createdAtMs - b.createdAtMs);
  }

  listGroups(workspaceId: string): ScimGroupRecord[] {
    const groups = this.groupsByWorkspace.get(workspaceId);
    if (!groups) {
      return [];
    }

    return [...groups.values()].sort((a, b) => a.createdAtMs - b.createdAtMs);
  }

  listMappings(workspaceId: string): ScimGroupRoleMappingRecord[] {
    const mappings = this.mappingsByWorkspace.get(workspaceId);
    if (!mappings) {
      return [];
    }

    return [...mappings.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  upsertMapping(
    workspaceId: string,
    input: UpsertScimGroupRoleMappingRequest
  ): ScimGroupRoleMappingRecord {
    const now = Date.now();
    const key = sanitizeGroupName(input.externalGroup);
    const mappings = this.mappingsByWorkspace.get(workspaceId) ?? new Map<string, ScimGroupRoleMappingRecord>();
    const existing = mappings.get(key);
    const record: ScimGroupRoleMappingRecord = {
      id: existing?.id ?? createId("scimmapping"),
      externalGroup: input.externalGroup,
      workspaceId: input.workspaceId,
      role: input.role,
      updatedAtMs: now
    };
    mappings.set(key, record);
    this.mappingsByWorkspace.set(workspaceId, mappings);
    return record;
  }

  upsertUser(workspaceId: string, input: ScimUserInput): ScimUserRecord {
    const now = Date.now();
    const userId = input.id ?? createId("scimuser");
    const users = this.usersByWorkspace.get(workspaceId) ?? new Map<string, ScimUserRecord>();
    const existing = users.get(userId);
    const resolvedRole = this.resolveRoleByGroups(workspaceId, input.groups, input.role);
    const record: ScimUserRecord = {
      id: userId,
      workspaceId,
      userName: input.userName,
      ...(input.displayName ? { displayName: input.displayName } : {}),
      active: input.active ?? true,
      role: resolvedRole.role,
      emails: normalizeEmails(input.emails),
      ...(input.externalId ? { externalId: input.externalId } : {}),
      groups: Array.isArray(input.groups) ? input.groups : [],
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };
    users.set(userId, record);
    this.usersByWorkspace.set(workspaceId, users);
    return record;
  }

  removeUser(workspaceId: string, userId: string): boolean {
    const users = this.usersByWorkspace.get(workspaceId);
    if (!users) {
      return false;
    }

    const removed = users.delete(userId);
    if (!removed) {
      return false;
    }

    const groups = this.groupsByWorkspace.get(workspaceId);
    if (!groups) {
      return true;
    }
    for (const [groupId, group] of groups.entries()) {
      groups.set(groupId, {
        ...group,
        memberUserIds: group.memberUserIds.filter((candidate) => candidate !== userId),
        updatedAtMs: Date.now()
      });
    }

    return true;
  }

  upsertGroup(workspaceId: string, input: ScimGroupInput): ScimGroupRecord {
    const now = Date.now();
    const groupId = input.id ?? createId("scimgroup");
    const groups = this.groupsByWorkspace.get(workspaceId) ?? new Map<string, ScimGroupRecord>();
    const existing = groups.get(groupId);
    const record: ScimGroupRecord = {
      id: groupId,
      workspaceId,
      displayName: input.displayName,
      ...(input.externalId ? { externalId: input.externalId } : {}),
      memberUserIds: Array.isArray(input.memberUserIds) ? [...new Set(input.memberUserIds)] : [],
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };
    groups.set(groupId, record);
    this.groupsByWorkspace.set(workspaceId, groups);
    return record;
  }

  removeGroup(workspaceId: string, groupId: string): boolean {
    const groups = this.groupsByWorkspace.get(workspaceId);
    if (!groups) {
      return false;
    }

    return groups.delete(groupId);
  }

  private resolveRoleByGroups(
    workspaceId: string,
    groups: string[] | undefined,
    fallbackRole: Role | undefined
  ): {
    role: Role;
    mappedWorkspaceId?: string;
  } {
    const defaultRole = normalizeRole(fallbackRole, "operator");
    if (!groups || groups.length === 0) {
      return {
        role: defaultRole
      };
    }

    const mappings = this.mappingsByWorkspace.get(workspaceId);
    if (!mappings) {
      return {
        role: defaultRole
      };
    }

    for (const group of groups) {
      const mapping = mappings.get(sanitizeGroupName(group));
      if (!mapping) {
        continue;
      }

      return {
        role: mapping.role,
        mappedWorkspaceId: mapping.workspaceId
      };
    }

    return {
      role: defaultRole
    };
  }

  private toPublicTokenRecord(input: ScimTokenInternal): ScimTokenRecord {
    return {
      id: input.id,
      workspaceId: input.workspaceId,
      name: input.name,
      createdAtMs: input.createdAtMs,
      ...(typeof input.lastUsedAtMs === "number" ? { lastUsedAtMs: input.lastUsedAtMs } : {}),
      ...(typeof input.expiresAtMs === "number" ? { expiresAtMs: input.expiresAtMs } : {}),
      ...(typeof input.revokedAtMs === "number" ? { revokedAtMs: input.revokedAtMs } : {})
    };
  }
}
