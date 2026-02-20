import type {
  LdapConfigRecord,
  LdapSyncRequest,
  LdapSyncResult,
  UpdateLdapConfigRequest
} from "@clawos/shared-types";

import type { InMemoryScimStore } from "../scim/store.js";

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeGroups(groups: unknown): string[] {
  if (!Array.isArray(groups)) {
    return [];
  }

  return groups
    .map((group) => asString(group))
    .filter((group): group is string => typeof group === "string");
}

function defaultConfig(workspaceId: string): LdapConfigRecord {
  return {
    enabled: false,
    host: "ldap.example.invalid",
    port: 636,
    useTls: true,
    bindDn: "cn=readonly,dc=example,dc=com",
    baseDn: "dc=example,dc=com",
    userFilter: "(objectClass=person)",
    groupFilter: "(objectClass=group)",
    defaultWorkspaceId: workspaceId,
    updatedAtMs: 0
  };
}

export class InMemoryLdapStore {
  private readonly configs = new Map<string, LdapConfigRecord>();

  getConfig(workspaceId: string): LdapConfigRecord {
    const existing = this.configs.get(workspaceId);
    if (existing) {
      return {
        ...existing
      };
    }

    const created = defaultConfig(workspaceId);
    this.configs.set(workspaceId, created);
    return {
      ...created
    };
  }

  updateConfig(
    workspaceId: string,
    input: UpdateLdapConfigRequest,
    updatedByUserId: string
  ): LdapConfigRecord {
    const current = this.getConfig(workspaceId);
    const host = asString(input.host);
    const bindDn = asString(input.bindDn);
    const baseDn = asString(input.baseDn);
    const userFilter = asString(input.userFilter);
    const groupFilter = asString(input.groupFilter);
    const defaultWorkspaceId = asString(input.defaultWorkspaceId);
    const bindSecretRef = asString(input.bindSecret)
      ? `vault://identity/ldap/${workspaceId}/bind-secret`
      : current.bindSecretRef;

    const updated: LdapConfigRecord = {
      ...current,
      ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
      ...(host ? { host } : {}),
      ...(typeof input.port === "number" && Number.isFinite(input.port) && input.port > 0
        ? { port: Math.floor(input.port) }
        : {}),
      ...(typeof input.useTls === "boolean" ? { useTls: input.useTls } : {}),
      ...(bindDn ? { bindDn } : {}),
      ...(bindSecretRef ? { bindSecretRef } : {}),
      ...(baseDn ? { baseDn } : {}),
      ...(userFilter ? { userFilter } : {}),
      ...(groupFilter ? { groupFilter } : {}),
      ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}),
      updatedAtMs: Date.now(),
      updatedByUserId
    };

    this.configs.set(workspaceId, updated);
    return {
      ...updated
    };
  }

  syncUsersFromPayload(
    workspaceId: string,
    request: LdapSyncRequest,
    scimStore: InMemoryScimStore
  ): LdapSyncResult {
    const startedAtMs = Date.now();
    const dryRun = request.dryRun === true;
    const warnings: string[] = [];
    const users = Array.isArray(request.users) ? request.users : [];
    const groupMembers = new Map<string, Set<string>>();

    let syncedUsers = 0;
    for (const user of users) {
      const userName = asString(user?.userName);
      if (!userName) {
        warnings.push("Skipped LDAP user entry with missing userName");
        continue;
      }

      const normalizedGroups = sanitizeGroups(user?.groups);
      if (dryRun) {
        syncedUsers += 1;
        for (const group of normalizedGroups) {
          const members = groupMembers.get(group) ?? new Set<string>();
          members.add(`dryrun:${userName}`);
          groupMembers.set(group, members);
        }
        continue;
      }

      const displayName = asString(user?.displayName);
      const email = asString(user?.email);
      const upserted = scimStore.upsertUser(workspaceId, {
        userName,
        ...(displayName ? { displayName } : {}),
        ...(email ? { emails: [email.toLowerCase()] } : {}),
        groups: normalizedGroups,
        active: true
      });

      syncedUsers += 1;
      for (const group of normalizedGroups) {
        const members = groupMembers.get(group) ?? new Set<string>();
        members.add(upserted.id);
        groupMembers.set(group, members);
      }
    }

    if (!dryRun) {
      for (const [groupName, members] of groupMembers.entries()) {
        scimStore.upsertGroup(workspaceId, {
          displayName: groupName,
          memberUserIds: [...members]
        });
      }
    }

    return {
      startedAtMs,
      completedAtMs: Date.now(),
      dryRun,
      syncedUsers,
      syncedGroups: groupMembers.size,
      warnings
    };
  }
}
