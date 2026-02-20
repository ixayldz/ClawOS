import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  PostgresCheckpointStore,
  PostgresDeadLetterQueue,
  PostgresWalStore,
  RecoveryService
} from "../../src/index.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIfPostgres = testDatabaseUrl ? describe : describe.skip;

describeIfPostgres("postgres recovery service", () => {
  let recovery: RecoveryService;

  beforeAll(() => {
    const wal = new PostgresWalStore({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
    const checkpoints = new PostgresCheckpointStore({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
    const deadLetters = new PostgresDeadLetterQueue({
      connectionString: testDatabaseUrl,
      maxConnections: 1
    });
    recovery = new RecoveryService(wal, checkpoints, deadLetters);
  });

  afterAll(async () => {
    await recovery.close();
  });

  it("persists wal lifecycle, checkpoints and dead-letters", async () => {
    const before = await recovery.status();

    const committed = await recovery.beginOperation(
      `trace-commit-${Date.now().toString(16)}`,
      "message.execute",
      { phase: "commit" }
    );
    await recovery.commitOperation(committed.id);

    const failed = await recovery.beginOperation(
      `trace-fail-${Date.now().toString(16)}`,
      "message.execute",
      { phase: "fail" }
    );
    await recovery.failOperation(
      failed.id,
      failed.traceId,
      failed.operation,
      "forced-failure",
      failed.payload
    );

    const checkpoint = await recovery.createCheckpoint({
      traceId: failed.traceId,
      status: "error"
    });
    expect(checkpoint.id).toBeTypeOf("string");

    const deadLetters = await recovery.listDeadLetters();
    const failedRecord = deadLetters.find((record) => record.traceId === failed.traceId);
    expect(failedRecord).toBeDefined();
    if (!failedRecord) {
      throw new Error("Expected failed dead-letter record");
    }

    const replayed = await recovery.replayDeadLetter(failedRecord.id);
    expect(replayed?.replayCount).toBeGreaterThanOrEqual(1);

    const after = await recovery.status();
    expect(after.pendingWalCount).toBe(before.pendingWalCount);
    expect(after.deadLetterCount).toBeGreaterThanOrEqual(before.deadLetterCount + 1);
    expect(after.lastCheckpointAtMs).toBeGreaterThan(0);
  });
});
