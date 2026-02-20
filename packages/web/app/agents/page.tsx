import { revalidatePath } from "next/cache";

import { createAgent, deleteAgent, listAgents, updateAgent } from "../../lib/gateway-api";

async function createAgentAction(formData: FormData): Promise<void> {
  "use server";

  const name = String(formData.get("name") ?? "").trim();
  const model = String(formData.get("model") ?? "").trim();
  const status = String(formData.get("status") ?? "active") as "active" | "paused" | "error";

  if (!name || !model) {
    return;
  }

  await createAgent({ name, model, status });
  revalidatePath("/agents");
  revalidatePath("/");
}

async function deleteAgentAction(formData: FormData): Promise<void> {
  "use server";

  const agentId = String(formData.get("agentId") ?? "");
  if (!agentId) {
    return;
  }

  await deleteAgent(agentId);
  revalidatePath("/agents");
  revalidatePath("/");
}

async function updateAgentAction(formData: FormData): Promise<void> {
  "use server";

  const agentId = String(formData.get("agentId") ?? "").trim();
  if (!agentId) {
    return;
  }

  const name = String(formData.get("name") ?? "").trim();
  const model = String(formData.get("model") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const configRaw = String(formData.get("config") ?? "").trim();

  const payload: {
    name?: string;
    model?: string;
    status?: "active" | "paused" | "error";
    config?: Record<string, unknown>;
  } = {};

  if (name) {
    payload.name = name;
  }
  if (model) {
    payload.model = model;
  }
  if (status === "active" || status === "paused" || status === "error") {
    payload.status = status;
  }
  if (configRaw) {
    try {
      const parsed = JSON.parse(configRaw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload.config = parsed as Record<string, unknown>;
      } else {
        return;
      }
    } catch {
      return;
    }
  }

  if (Object.keys(payload).length === 0) {
    return;
  }

  await updateAgent(agentId, payload);
  revalidatePath("/agents");
  revalidatePath("/");
}

export default async function AgentsPage() {
  const { agents } = await listAgents(50);

  return (
    <main className="container">
      <h1>Agent Manager</h1>
      <p>Create, list, and remove runtime agents.</p>

      <section className="card">
        <h2>Create Agent</h2>
        <form action={createAgentAction} className="form-inline">
          <input name="name" placeholder="Agent name" required />
          <select name="model" defaultValue="openai/gpt-5.2-2025-12-11" required>
            <option value="openai/gpt-5.2-2025-12-11">OpenAI — gpt-5.2-2025-12-11</option>
            <option value="anthropic/claude-opus-4-6">Anthropic — claude-opus-4-6</option>
            <option value="google/gemini-3.1-pro-preview">Google — gemini-3.1-pro-preview</option>
          </select>
          <select name="status" defaultValue="active">
            <option value="active">active</option>
            <option value="paused">paused</option>
            <option value="error">error</option>
          </select>
          <button type="submit">Create</button>
        </form>
      </section>

      <section className="card">
        <h2>Agents</h2>
        {agents.length === 0 ? (
          <p>No agents found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Edit</th>
                  <th>Current Model</th>
                  <th>Current Status</th>
                  <th>Current Config</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((agent) => (
                  <tr key={agent.id}>
                    <td>
                      <code>{agent.id}</code>
                    </td>
                    <td>
                      <form action={updateAgentAction} className="form-inline">
                        <input type="hidden" name="agentId" value={agent.id} />
                        <input name="name" defaultValue={agent.name} required />
                        <select name="model" defaultValue={agent.model} required>
                          <option value="openai/gpt-5.2-2025-12-11">OpenAI — gpt-5.2-2025-12-11</option>
                          <option value="anthropic/claude-opus-4-6">Anthropic — claude-opus-4-6</option>
                          <option value="google/gemini-3.1-pro-preview">Google — gemini-3.1-pro-preview</option>
                        </select>
                        <select name="status" defaultValue={agent.status}>
                          <option value="active">active</option>
                          <option value="paused">paused</option>
                          <option value="error">error</option>
                        </select>
                        <input
                          name="config"
                          defaultValue={agent.config ? JSON.stringify(agent.config) : ""}
                          placeholder='{"key":"value"}'
                        />
                        <button type="submit">Save</button>
                      </form>
                    </td>
                    <td>{agent.model}</td>
                    <td>{agent.status}</td>
                    <td>
                      <code>{agent.config ? JSON.stringify(agent.config) : "{}"}</code>
                    </td>
                    <td>
                      <form action={deleteAgentAction} className="form-inline">
                        <input type="hidden" name="agentId" value={agent.id} />
                        <button type="submit" className="danger">
                          Delete
                        </button>
                      </form>
                    </td>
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
