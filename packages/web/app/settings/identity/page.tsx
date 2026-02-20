import Link from "next/link";
import { revalidatePath } from "next/cache";

import {
  createScimToken,
  getLdapConfig,
  getMfaPolicy,
  getSamlMetadata,
  getSamlStatus,
  listScimMappings,
  listScimTokens,
  revokeScimToken,
  runLdapSync,
  updateLdapConfig,
  updateMfaPolicy,
  updateSamlConfig,
  upsertScimMapping
} from "../../../lib/gateway-api";

function parseBoolean(value: FormDataEntryValue | null, fallback: boolean): boolean {
  if (typeof value !== "string") {
    return fallback;
  }

  return value === "true";
}

function parseOptionalString(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalNumber(value: FormDataEntryValue | null): number | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }

  return Math.floor(parsed);
}

function parseCsvList(value: FormDataEntryValue | null): string[] {
  if (typeof value !== "string") {
    return [];
  }

  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function parseLineList(value: FormDataEntryValue | null): string[] {
  if (typeof value !== "string") {
    return [];
  }

  return value
    .split(/\r?\n/g)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

async function updateSamlAction(formData: FormData): Promise<void> {
  "use server";

  const enabled = parseBoolean(formData.get("enabled"), false);
  const payload = {
    enabled,
    ...(parseOptionalString(formData.get("spEntityId"))
      ? { spEntityId: String(formData.get("spEntityId")) }
      : {}),
    ...(parseOptionalString(formData.get("acsUrl")) ? { acsUrl: String(formData.get("acsUrl")) } : {}),
    ...(parseOptionalString(formData.get("idpSsoUrl"))
      ? { idpSsoUrl: String(formData.get("idpSsoUrl")) }
      : {}),
    ...(parseOptionalString(formData.get("defaultWorkspaceId"))
      ? { defaultWorkspaceId: String(formData.get("defaultWorkspaceId")) }
      : {}),
    ...(parseOptionalString(formData.get("defaultRole"))
      ? {
          defaultRole: String(formData.get("defaultRole")) as "owner" | "admin" | "operator" | "viewer"
        }
      : {})
  };

  await updateSamlConfig(payload);
  revalidatePath("/settings/identity");
}

async function createScimTokenAction(formData: FormData): Promise<void> {
  "use server";

  const name = parseOptionalString(formData.get("name"));
  if (!name) {
    return;
  }

  const ttlDays = parseOptionalNumber(formData.get("ttlDays"));
  await createScimToken({
    name,
    ...(typeof ttlDays === "number" ? { ttlDays } : {})
  });
  revalidatePath("/settings/identity");
}

async function revokeScimTokenAction(formData: FormData): Promise<void> {
  "use server";

  const tokenId = parseOptionalString(formData.get("tokenId"));
  if (!tokenId) {
    return;
  }

  await revokeScimToken(tokenId);
  revalidatePath("/settings/identity");
}

async function upsertScimMappingAction(formData: FormData): Promise<void> {
  "use server";

  const externalGroup = parseOptionalString(formData.get("externalGroup"));
  const workspaceId = parseOptionalString(formData.get("workspaceId"));
  const role = parseOptionalString(formData.get("role")) as "owner" | "admin" | "operator" | "viewer" | undefined;
  if (!externalGroup || !workspaceId || !role) {
    return;
  }

  await upsertScimMapping({
    externalGroup,
    workspaceId,
    role
  });
  revalidatePath("/settings/identity");
}

async function updateLdapAction(formData: FormData): Promise<void> {
  "use server";

  const payload = {
    enabled: parseBoolean(formData.get("enabled"), false),
    ...(parseOptionalString(formData.get("host")) ? { host: String(formData.get("host")) } : {}),
    ...(typeof parseOptionalNumber(formData.get("port")) === "number"
      ? { port: Number(formData.get("port")) }
      : {}),
    useTls: parseBoolean(formData.get("useTls"), true),
    ...(parseOptionalString(formData.get("bindDn")) ? { bindDn: String(formData.get("bindDn")) } : {}),
    ...(parseOptionalString(formData.get("bindSecret"))
      ? { bindSecret: String(formData.get("bindSecret")) }
      : {}),
    ...(parseOptionalString(formData.get("baseDn")) ? { baseDn: String(formData.get("baseDn")) } : {}),
    ...(parseOptionalString(formData.get("userFilter"))
      ? { userFilter: String(formData.get("userFilter")) }
      : {}),
    ...(parseOptionalString(formData.get("groupFilter"))
      ? { groupFilter: String(formData.get("groupFilter")) }
      : {}),
    ...(parseOptionalString(formData.get("defaultWorkspaceId"))
      ? { defaultWorkspaceId: String(formData.get("defaultWorkspaceId")) }
      : {})
  };

  await updateLdapConfig(payload);
  revalidatePath("/settings/identity");
}

async function runLdapSyncAction(formData: FormData): Promise<void> {
  "use server";

  const dryRun = parseBoolean(formData.get("dryRun"), true);
  const usersJson = parseOptionalString(formData.get("usersJson"));
  let users:
    | Array<{
        userName: string;
        displayName?: string;
        email?: string;
        groups?: string[];
      }>
    | undefined;

  if (usersJson) {
    try {
      const parsed = JSON.parse(usersJson) as unknown;
      if (Array.isArray(parsed)) {
        users = parsed
          .filter(
            (entry): entry is Record<string, unknown> =>
              typeof entry === "object" && entry !== null && typeof entry.userName === "string"
          )
          .map((entry) => ({
            userName: String(entry.userName),
            ...(typeof entry.displayName === "string" ? { displayName: entry.displayName } : {}),
            ...(typeof entry.email === "string" ? { email: entry.email } : {}),
            ...(Array.isArray(entry.groups)
              ? {
                  groups: entry.groups
                    .filter((group): group is string => typeof group === "string")
                    .map((group) => group.trim())
                    .filter((group) => group.length > 0)
                }
              : {})
          }));
      }
    } catch {
      users = undefined;
    }
  }

  await runLdapSync({
    dryRun,
    ...(users ? { users } : {})
  });
  revalidatePath("/settings/identity");
}

async function updateMfaPolicyAction(formData: FormData): Promise<void> {
  "use server";

  const requiredRoles = parseCsvList(formData.get("requiredRoles")).filter(
    (
      role
    ): role is
      | "owner"
      | "admin"
      | "operator"
      | "viewer" => role === "owner" || role === "admin" || role === "operator" || role === "viewer"
  );
  const criticalActions = parseLineList(formData.get("criticalActions"));
  const stepUpTtlMinutes = parseOptionalNumber(formData.get("stepUpTtlMinutes"));

  await updateMfaPolicy({
    enabled: parseBoolean(formData.get("enabled"), false),
    ...(requiredRoles.length > 0 ? { requiredRoles } : {}),
    ...(typeof stepUpTtlMinutes === "number" ? { stepUpTtlMinutes } : {}),
    ...(criticalActions.length > 0 ? { criticalActions } : {})
  });
  revalidatePath("/settings/identity");
}

export default async function IdentitySettingsPage() {
  const [saml, samlMetadata, scimTokens, scimMappings, ldap, mfa] = await Promise.all([
    getSamlStatus(),
    getSamlMetadata(),
    listScimTokens(),
    listScimMappings(),
    getLdapConfig(),
    getMfaPolicy()
  ]);

  return (
    <main className="container">
      <h1>Identity Settings</h1>
      <p>Enterprise identity controls for SAML SSO, SCIM provisioning, LDAP sync, and MFA policy.</p>
      <p>
        <Link href="/settings">Back to settings</Link>
      </p>

      <section className="card">
        <h2>SAML SSO</h2>
        <form action={updateSamlAction} className="settings-form">
          <label>
            Enabled
            <select name="enabled" defaultValue={String(saml?.enabled ?? false)}>
              <option value="false">disabled</option>
              <option value="true">enabled</option>
            </select>
          </label>
          <label>
            SP Entity ID
            <input name="spEntityId" defaultValue={saml?.spEntityId ?? ""} />
          </label>
          <label>
            ACS URL
            <input name="acsUrl" defaultValue={saml?.acsUrl ?? ""} />
          </label>
          <label>
            IdP SSO URL
            <input name="idpSsoUrl" defaultValue={saml?.idpSsoUrl ?? ""} />
          </label>
          <label>
            Default workspace
            <input name="defaultWorkspaceId" defaultValue={saml?.defaultWorkspaceId ?? ""} />
          </label>
          <label>
            Default role
            <select name="defaultRole" defaultValue={saml?.defaultRole ?? "operator"}>
              <option value="owner">owner</option>
              <option value="admin">admin</option>
              <option value="operator">operator</option>
              <option value="viewer">viewer</option>
            </select>
          </label>
          <button type="submit">Save SAML settings</button>
        </form>
        <details>
          <summary>SP Metadata XML</summary>
          <pre className="code-block">{samlMetadata ?? "No metadata generated."}</pre>
        </details>
      </section>

      <section className="card">
        <h2>SCIM Provisioning</h2>
        <form action={createScimTokenAction} className="form-inline">
          <input name="name" placeholder="token name" required />
          <input name="ttlDays" type="number" min={1} max={3650} defaultValue={180} />
          <button type="submit">Create SCIM token</button>
        </form>
        <ul className="settings-list">
          {scimTokens.length === 0 ? (
            <li>No SCIM tokens created.</li>
          ) : (
            scimTokens.map((token) => (
              <li key={token.id}>
                <span>
                  <strong>{token.name}</strong> ({token.id}) {token.revokedAtMs ? "- revoked" : "- active"}
                </span>
                <form action={revokeScimTokenAction}>
                  <input type="hidden" name="tokenId" value={token.id} />
                  <button type="submit" className="danger">
                    Revoke
                  </button>
                </form>
              </li>
            ))
          )}
        </ul>
        <h3>Group Role Mapping</h3>
        <form action={upsertScimMappingAction} className="form-inline">
          <input name="externalGroup" placeholder="external group" required />
          <input name="workspaceId" placeholder="workspace id" required />
          <select name="role" defaultValue="operator">
            <option value="owner">owner</option>
            <option value="admin">admin</option>
            <option value="operator">operator</option>
            <option value="viewer">viewer</option>
          </select>
          <button type="submit">Save mapping</button>
        </form>
        <ul className="settings-list">
          {scimMappings.length === 0 ? (
            <li>No SCIM mappings configured.</li>
          ) : (
            scimMappings.map((mapping) => (
              <li key={mapping.id}>
                <span>
                  {mapping.externalGroup} - {mapping.role} - {mapping.workspaceId}
                </span>
              </li>
            ))
          )}
        </ul>
      </section>

      <section className="card">
        <h2>LDAP / Active Directory</h2>
        <form action={updateLdapAction} className="settings-form">
          <label>
            Enabled
            <select name="enabled" defaultValue={String(ldap?.enabled ?? false)}>
              <option value="false">disabled</option>
              <option value="true">enabled</option>
            </select>
          </label>
          <label>
            Host
            <input name="host" defaultValue={ldap?.host ?? ""} />
          </label>
          <label>
            Port
            <input name="port" type="number" min={1} max={65535} defaultValue={ldap?.port ?? 636} />
          </label>
          <label>
            Use TLS
            <select name="useTls" defaultValue={String(ldap?.useTls ?? true)}>
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          </label>
          <label>
            Bind DN
            <input name="bindDn" defaultValue={ldap?.bindDn ?? ""} />
          </label>
          <label>
            Bind Secret
            <input name="bindSecret" type="password" />
          </label>
          <label>
            Base DN
            <input name="baseDn" defaultValue={ldap?.baseDn ?? ""} />
          </label>
          <label>
            User Filter
            <input name="userFilter" defaultValue={ldap?.userFilter ?? ""} />
          </label>
          <label>
            Group Filter
            <input name="groupFilter" defaultValue={ldap?.groupFilter ?? ""} />
          </label>
          <label>
            Default workspace
            <input name="defaultWorkspaceId" defaultValue={ldap?.defaultWorkspaceId ?? ""} />
          </label>
          <button type="submit">Save LDAP settings</button>
        </form>

        <form action={runLdapSyncAction} className="settings-form">
          <label>
            Dry run
            <select name="dryRun" defaultValue="true">
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          </label>
          <label>
            Users JSON (optional)
            <textarea
              name="usersJson"
              defaultValue='[{"userName":"alice","displayName":"Alice","email":"alice@example.com","groups":["it-admins"]}]'
            />
          </label>
          <button type="submit">Run LDAP sync</button>
        </form>
      </section>

      <section className="card">
        <h2>MFA Policy</h2>
        <form action={updateMfaPolicyAction} className="settings-form">
          <label>
            Enabled
            <select name="enabled" defaultValue={String(mfa?.enabled ?? false)}>
              <option value="false">disabled</option>
              <option value="true">enabled</option>
            </select>
          </label>
          <label>
            Required roles (comma separated)
            <input name="requiredRoles" defaultValue={mfa?.requiredRoles.join(",") ?? "owner,admin"} />
          </label>
          <label>
            Step-up TTL (minutes)
            <input
              name="stepUpTtlMinutes"
              type="number"
              min={1}
              max={24 * 60}
              defaultValue={mfa?.stepUpTtlMinutes ?? 15}
            />
          </label>
          <label>
            Critical actions (one per line, supports `*`)
            <textarea
              name="criticalActions"
              defaultValue={(mfa?.criticalActions ?? ["POST /agents", "PUT /settings/*"]).join("\n")}
            />
          </label>
          <button type="submit">Save MFA policy</button>
        </form>
      </section>
    </main>
  );
}
