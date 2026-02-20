import Link from "next/link";
import { revalidatePath } from "next/cache";
import type { Channel } from "@clawos/shared-types";

import {
  getGeneralSettings,
  listChannelSettings,
  updateChannelSetting,
  updateGeneralSettings
} from "../../lib/gateway-api";

async function updateChannelAction(formData: FormData): Promise<void> {
  "use server";

  const channel = String(formData.get("channel") ?? "") as
    | Channel;
  const enabled = String(formData.get("enabled") ?? "") === "true";

  if (!channel) {
    return;
  }

  await updateChannelSetting(channel, enabled);
  revalidatePath("/settings");
}

async function updateGeneralAction(formData: FormData): Promise<void> {
  "use server";

  const defaultModel = String(formData.get("defaultModel") ?? "").trim();
  const auditRetentionDays = Number(formData.get("auditRetentionDays") ?? 0);
  const maintenanceMode = String(formData.get("maintenanceMode") ?? "false") === "true";

  if (!defaultModel || !Number.isFinite(auditRetentionDays) || auditRetentionDays < 1) {
    return;
  }

  await updateGeneralSettings({
    defaultModel,
    auditRetentionDays: Math.floor(auditRetentionDays),
    maintenanceMode
  });
  revalidatePath("/settings");
  revalidatePath("/");
}

export default async function SettingsPage() {
  const [channels, general] = await Promise.all([listChannelSettings(), getGeneralSettings()]);

  return (
    <main className="container">
      <h1>Settings</h1>
      <p>Channel and gateway runtime settings.</p>

      <section className="card">
        <h2>Channels</h2>
        {channels.length === 0 ? (
          <p>No channel settings found.</p>
        ) : (
          <ul className="settings-list">
            {channels.map((item) => {
              const next = !item.enabled;
              return (
                <li key={item.channel}>
                  <span>
                    <strong>{item.channel}</strong> - {item.enabled ? "enabled" : "disabled"}
                  </span>
                  <form action={updateChannelAction}>
                    <input type="hidden" name="channel" value={item.channel} />
                    <input type="hidden" name="enabled" value={String(next)} />
                    <button type="submit">{next ? "Enable" : "Disable"}</button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Gateway</h2>
        <form action={updateGeneralAction} className="settings-form">
          <label>
            Default model
            <select
              name="defaultModel"
              defaultValue={general?.defaultModel ?? "openai/gpt-5.2-2025-12-11"}
              required
            >
              <option value="openai/gpt-5.2-2025-12-11">OpenAI — gpt-5.2-2025-12-11</option>
              <option value="anthropic/claude-opus-4-6">Anthropic — claude-opus-4-6</option>
              <option value="google/gemini-3.1-pro-preview">Google — gemini-3.1-pro-preview</option>
            </select>
          </label>
          <label>
            Audit retention (days)
            <input
              name="auditRetentionDays"
              type="number"
              min={1}
              max={3650}
              defaultValue={general?.auditRetentionDays ?? 30}
              required
            />
          </label>
          <label>
            Maintenance mode
            <select name="maintenanceMode" defaultValue={String(general?.maintenanceMode ?? false)}>
              <option value="false">disabled</option>
              <option value="true">enabled</option>
            </select>
          </label>
          <button type="submit">Save gateway settings</button>
        </form>

        <dl className="health-list">
          <div>
            <dt>Gateway URL</dt>
            <dd>{process.env.GATEWAY_URL ?? "http://localhost:18789"}</dd>
          </div>
          <div>
            <dt>Rate Limit (per minute)</dt>
            <dd>{process.env.RATE_LIMIT_PER_MINUTE ?? "30"}</dd>
          </div>
        </dl>
        <p>
          <Link href="/settings/identity">Open identity settings</Link>
        </p>
      </section>
    </main>
  );
}
