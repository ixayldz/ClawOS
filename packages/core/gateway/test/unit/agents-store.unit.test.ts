import { describe, expect, it } from "vitest";

import { InMemoryAgentStore } from "../../src/agents/store.js";

describe("InMemoryAgentStore", () => {
  const workspaceId = "workspace-a";

  it("creates and lists agents", async () => {
    const store = new InMemoryAgentStore();
    await store.create(workspaceId, {
      name: "Ops Agent",
      model: "openai/gpt-4o-mini"
    });
    await store.create(workspaceId, {
      name: "Sec Agent",
      model: "anthropic/claude-sonnet-4-6"
    });

    const listed = await store.list(workspaceId, { limit: 10 });
    expect(listed.agents.length).toBe(2);
    expect(listed.agents[0]?.name).toBe("Sec Agent");
    expect(listed.agents[0]?.workspaceId).toBe(workspaceId);
  });

  it("deletes agent by id", async () => {
    const store = new InMemoryAgentStore();
    const created = await store.create(workspaceId, {
      name: "Temp",
      model: "openai/gpt-4o-mini"
    });

    expect(await store.delete(workspaceId, created.id)).toBe(true);
    expect(await store.get(workspaceId, created.id)).toBeNull();
  });

  it("updates agent fields", async () => {
    const store = new InMemoryAgentStore();
    const created = await store.create(workspaceId, {
      name: "Planner",
      model: "openai/gpt-4o-mini",
      status: "active",
      config: {
        region: "us"
      }
    });

    const updated = await store.update(workspaceId, created.id, {
      model: "openai/gpt-4.1-mini",
      status: "paused",
      config: {
        region: "eu"
      }
    });

    expect(updated).not.toBeNull();
    expect(updated?.model).toBe("openai/gpt-4.1-mini");
    expect(updated?.status).toBe("paused");
    expect(updated?.config).toEqual({ region: "eu" });
    expect(updated?.updatedAtMs).toBeGreaterThanOrEqual(created.updatedAtMs);
  });

  it("isolates agents across workspaces", async () => {
    const store = new InMemoryAgentStore();
    const a = await store.create("workspace-a", {
      name: "A Agent",
      model: "openai/gpt-4o-mini"
    });
    const b = await store.create("workspace-b", {
      name: "B Agent",
      model: "openai/gpt-4o-mini"
    });

    expect((await store.list("workspace-a")).agents.map((agent) => agent.id)).toContain(a.id);
    expect((await store.list("workspace-a")).agents.map((agent) => agent.id)).not.toContain(b.id);
    expect(await store.get("workspace-b", a.id)).toBeNull();
  });
});
