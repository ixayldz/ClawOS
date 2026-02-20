import { describe, expect, it } from "vitest";

import { InMemorySemanticStore } from "../../src/semantic/in-memory-store.js";
import { SemanticMemoryManager } from "../../src/semantic/manager.js";

describe("SemanticMemoryManager", () => {
  it("stores semantic memory and returns relevant matches", async () => {
    const manager = new SemanticMemoryManager(new InMemorySemanticStore(), {
      defaultTopK: 3
    });

    await manager.remember({
      workspaceId: "workspace-a",
      userId: "user-1",
      channel: "slack",
      content: "Invoice policy for enterprise clients"
    });
    await manager.remember({
      workspaceId: "workspace-a",
      userId: "user-1",
      channel: "webchat",
      content: "Team lunch menu and social notes"
    });

    const matches = await manager.search({
      workspaceId: "workspace-a",
      userId: "user-1",
      query: "invoice rules"
    });

    expect(matches).toHaveLength(2);
    expect(matches[0]?.content.toLowerCase()).toContain("invoice");
  });

  it("builds rag context with scores", async () => {
    const manager = new SemanticMemoryManager(new InMemorySemanticStore(), {
      defaultTopK: 2,
      ragMaxChars: 200
    });

    await manager.remember({
      workspaceId: "workspace-a",
      userId: "user-1",
      content: "Escalation policy says notify finance owner"
    });

    const rag = await manager.buildRagContext({
      workspaceId: "workspace-a",
      userId: "user-1",
      query: "finance escalation",
      topK: 2
    });

    expect(rag.matches.length).toBeGreaterThan(0);
    expect(rag.context).toContain("score=");
    expect(rag.context).toContain("finance");
  });
});
