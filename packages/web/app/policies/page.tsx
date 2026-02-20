import { revalidatePath } from "next/cache";

import {
  createPolicyRule,
  deletePolicyRule,
  listPolicyRules,
  updatePolicyRule
} from "../../lib/gateway-api";

type Channel =
  | "webchat"
  | "slack"
  | "whatsapp"
  | "telegram"
  | "discord"
  | "teams"
  | "signal"
  | "lark"
  | "feishu"
  | "imessage";
type Role = "owner" | "admin" | "operator" | "viewer";
type DataClass = "public" | "internal" | "confidential" | "pii";

function parseBoolean(value: FormDataEntryValue | null, fallback: boolean): boolean {
  if (typeof value !== "string") {
    return fallback;
  }

  return value === "true";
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

function parseOptionalBoolean(value: FormDataEntryValue | null): boolean | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }

  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }

  return undefined;
}

function parseOptionalString(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalEnum<T extends string>(value: FormDataEntryValue | null, allowed: readonly T[]): T | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  return allowed.includes(value as T) ? (value as T) : undefined;
}

function buildPayload(formData: FormData): {
  name: string;
  enabled?: boolean;
  priority?: number;
  action: "deny" | "require_approval";
  reason: string;
  match?: {
    toolNameContains?: string;
    contentPattern?: string;
    channel?: Channel;
    role?: Role;
    dataClass?: DataClass;
    outsideBusinessHours?: boolean;
  };
} | null {
  const name = parseOptionalString(formData.get("name"));
  const action = parseOptionalEnum(formData.get("action"), ["deny", "require_approval"] as const);
  const reason = parseOptionalString(formData.get("reason"));
  if (!name || !action || !reason) {
    return null;
  }

  const toolNameContains = parseOptionalString(formData.get("toolNameContains"));
  const contentPattern = parseOptionalString(formData.get("contentPattern"));
  const channel = parseOptionalEnum(formData.get("channel"), [
    "webchat",
    "slack",
    "whatsapp",
    "telegram",
    "discord",
    "teams",
    "signal",
    "lark",
    "feishu",
    "imessage"
  ] as const);
  const role = parseOptionalEnum(formData.get("role"), [
    "owner",
    "admin",
    "operator",
    "viewer"
  ] as const);
  const dataClass = parseOptionalEnum(formData.get("dataClass"), [
    "public",
    "internal",
    "confidential",
    "pii"
  ] as const);
  const outsideBusinessHours = parseOptionalBoolean(formData.get("outsideBusinessHours"));
  const priority = parseOptionalNumber(formData.get("priority"));

  const match = {
    ...(toolNameContains ? { toolNameContains } : {}),
    ...(contentPattern ? { contentPattern } : {}),
    ...(channel ? { channel } : {}),
    ...(role ? { role } : {}),
    ...(dataClass ? { dataClass } : {}),
    ...(typeof outsideBusinessHours === "boolean" ? { outsideBusinessHours } : {})
  };

  return {
    name,
    action,
    reason,
    enabled: parseBoolean(formData.get("enabled"), true),
    ...(typeof priority === "number" ? { priority } : {}),
    ...(Object.keys(match).length > 0 ? { match } : {})
  };
}

async function createRuleAction(formData: FormData): Promise<void> {
  "use server";

  const payload = buildPayload(formData);
  if (!payload) {
    return;
  }

  await createPolicyRule(payload);
  revalidatePath("/policies");
}

async function updateRuleAction(formData: FormData): Promise<void> {
  "use server";

  const ruleId = parseOptionalString(formData.get("ruleId"));
  const payload = buildPayload(formData);
  if (!ruleId || !payload) {
    return;
  }

  await updatePolicyRule(ruleId, payload);
  revalidatePath("/policies");
}

async function deleteRuleAction(formData: FormData): Promise<void> {
  "use server";

  const ruleId = parseOptionalString(formData.get("ruleId"));
  if (!ruleId) {
    return;
  }

  await deletePolicyRule(ruleId);
  revalidatePath("/policies");
}

export default async function PoliciesPage() {
  const rules = await listPolicyRules();

  return (
    <main className="container">
      <h1>Policy Editor</h1>
      <p>RBAC/ABAC policy rules for channel, role, data class, and content-based controls.</p>

      <section className="card">
        <h2>Create Rule</h2>
        <form action={createRuleAction} className="policy-grid">
          <input name="name" placeholder="Rule name" required />
          <select name="action" defaultValue="deny">
            <option value="deny">deny</option>
            <option value="require_approval">require_approval</option>
          </select>
          <input name="reason" placeholder="Reason" required />
          <input name="priority" type="number" min={0} max={10000} defaultValue={100} />
          <select name="enabled" defaultValue="true">
            <option value="true">enabled</option>
            <option value="false">disabled</option>
          </select>
          <input name="toolNameContains" placeholder="toolNameContains (optional)" />
          <input name="contentPattern" placeholder="contentPattern regex (optional)" />
          <select name="channel" defaultValue="">
            <option value="">channel:any</option>
            <option value="webchat">webchat</option>
            <option value="slack">slack</option>
            <option value="whatsapp">whatsapp</option>
            <option value="telegram">telegram</option>
            <option value="discord">discord</option>
            <option value="teams">teams</option>
            <option value="signal">signal</option>
            <option value="lark">lark</option>
            <option value="feishu">feishu</option>
            <option value="imessage">imessage</option>
          </select>
          <select name="role" defaultValue="">
            <option value="">role:any</option>
            <option value="owner">owner</option>
            <option value="admin">admin</option>
            <option value="operator">operator</option>
            <option value="viewer">viewer</option>
          </select>
          <select name="dataClass" defaultValue="">
            <option value="">dataClass:any</option>
            <option value="public">public</option>
            <option value="internal">internal</option>
            <option value="confidential">confidential</option>
            <option value="pii">pii</option>
          </select>
          <select name="outsideBusinessHours" defaultValue="">
            <option value="">outsideBusinessHours:any</option>
            <option value="true">outsideBusinessHours:true</option>
            <option value="false">outsideBusinessHours:false</option>
          </select>
          <button type="submit">Create rule</button>
        </form>
      </section>

      <section className="card">
        <h2>Rules</h2>
        {rules.length === 0 ? (
          <p className="muted-text">No custom policy rules.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Edit</th>
                  <th>Current</th>
                  <th>Match</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    {(() => {
                      const outsideBusinessHours = (
                        rule.match as {
                          outsideBusinessHours?: boolean;
                        }
                      ).outsideBusinessHours;

                      return (
                        <>
                          <td>
                            <code>{rule.id}</code>
                          </td>
                          <td>
                            <form action={updateRuleAction} className="policy-grid">
                              <input type="hidden" name="ruleId" value={rule.id} />
                              <input name="name" defaultValue={rule.name} required />
                              <select name="action" defaultValue={rule.action}>
                                <option value="deny">deny</option>
                                <option value="require_approval">require_approval</option>
                              </select>
                              <input name="reason" defaultValue={rule.reason} required />
                              <input
                                name="priority"
                                type="number"
                                min={0}
                                max={10000}
                                defaultValue={rule.priority}
                              />
                              <select name="enabled" defaultValue={String(rule.enabled)}>
                                <option value="true">enabled</option>
                                <option value="false">disabled</option>
                              </select>
                              <input
                                name="toolNameContains"
                                defaultValue={rule.match.toolNameContains ?? ""}
                                placeholder="toolNameContains"
                              />
                              <input
                                name="contentPattern"
                                defaultValue={rule.match.contentPattern ?? ""}
                                placeholder="contentPattern regex"
                              />
                              <select name="channel" defaultValue={rule.match.channel ?? ""}>
                                <option value="">channel:any</option>
                                <option value="webchat">webchat</option>
                                <option value="slack">slack</option>
                                <option value="whatsapp">whatsapp</option>
                                <option value="telegram">telegram</option>
                                <option value="discord">discord</option>
                                <option value="teams">teams</option>
                                <option value="signal">signal</option>
                                <option value="lark">lark</option>
                                <option value="feishu">feishu</option>
                                <option value="imessage">imessage</option>
                              </select>
                              <select name="role" defaultValue={rule.match.role ?? ""}>
                                <option value="">role:any</option>
                                <option value="owner">owner</option>
                                <option value="admin">admin</option>
                                <option value="operator">operator</option>
                                <option value="viewer">viewer</option>
                              </select>
                              <select name="dataClass" defaultValue={rule.match.dataClass ?? ""}>
                                <option value="">dataClass:any</option>
                                <option value="public">public</option>
                                <option value="internal">internal</option>
                                <option value="confidential">confidential</option>
                                <option value="pii">pii</option>
                              </select>
                              <select
                                name="outsideBusinessHours"
                                defaultValue={
                                  typeof outsideBusinessHours === "boolean"
                                    ? String(outsideBusinessHours)
                                    : ""
                                }
                              >
                                <option value="">outsideBusinessHours:any</option>
                                <option value="true">outsideBusinessHours:true</option>
                                <option value="false">outsideBusinessHours:false</option>
                              </select>
                              <button type="submit">Save</button>
                            </form>
                          </td>
                          <td>
                            <p>
                              <strong>{rule.name}</strong>
                            </p>
                            <p>
                              {rule.action} - {rule.enabled ? "enabled" : "disabled"}
                            </p>
                            <p>priority: {rule.priority}</p>
                            <p>{rule.reason}</p>
                          </td>
                          <td>
                            <code>{JSON.stringify(rule.match)}</code>
                          </td>
                          <td>
                            <form action={deleteRuleAction} className="form-inline">
                              <input type="hidden" name="ruleId" value={rule.id} />
                              <button type="submit" className="danger">
                                Delete
                              </button>
                            </form>
                          </td>
                        </>
                      );
                    })()}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
