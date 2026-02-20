import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MemoryManager } from "../../src/manager.js";
import { PostgresMemoryStore } from "../../src/store/postgres.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIfPostgres = testDatabaseUrl ? describe : describe.skip;

describeIfPostgres("PostgresMemoryStore", () => {
  let store: PostgresMemoryStore | null = null;
  let manager: MemoryManager | null = null;

  const workspaceId = `workspace-pg-${Date.now().toString(16)}`;
  const userId = "integration-user";
  const sessionId = `session-pg-${Date.now().toString(16)}`;

  beforeAll(async () => {
    store = new PostgresMemoryStore({
      connectionString: testDatabaseUrl as string,
      maxConnections: 1
    });
    manager = new MemoryManager(store);
  });

  afterAll(async () => {
    if (manager) {
      await manager.delete({
        workspaceId,
        userId
      });
    }

    if (store) {
      await store.close();
    }
  });

  it("stores and reads memory across manager instances", async () => {
    if (!manager || !store) {
      throw new Error("Postgres store not initialized");
    }

    await manager.append({
      workspaceId,
      userId,
      sessionId,
      channel: "webchat",
      role: "user",
      content: "remember this postgres entry"
    });

    const secondManager = new MemoryManager(store);
    const snapshot = await secondManager.getSession({
      workspaceId,
      userId,
      sessionId,
      channel: "webchat"
    });

    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]?.content).toContain("postgres");

    const listed = await secondManager.listByUser({
      workspaceId,
      userId
    });
    expect(listed.some((entry) => entry.sessionId === sessionId)).toBe(true);
  });
});
