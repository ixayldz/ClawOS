import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PostgresSemanticStore } from "../../src/semantic/postgres-store.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIfPostgres = testDatabaseUrl ? describe : describe.skip;

describeIfPostgres("PostgresSemanticStore", () => {
  let store: PostgresSemanticStore | null = null;
  const workspaceId = `workspace-sem-${Date.now().toString(16)}`;
  const userId = "integration-user";

  beforeAll(async () => {
    store = new PostgresSemanticStore({
      connectionString: testDatabaseUrl as string,
      maxConnections: 1
    });
  });

  afterAll(async () => {
    if (store) {
      await store.close();
    }
  });

  it("inserts and searches semantic rows", async () => {
    if (!store) {
      throw new Error("Store is not initialized");
    }

    await store.add({
      workspaceId,
      userId,
      channel: "webchat",
      content: "Budget escalation and invoice policy",
      vector: [1, 0, 0, 0, 0, 0, 0, 0],
      createdAtMs: Date.now()
    });

    const results = await store.search({
      workspaceId,
      userId,
      vector: [1, 0, 0, 0, 0, 0, 0, 0],
      topK: 3
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.content).toContain("invoice");
  });
});
