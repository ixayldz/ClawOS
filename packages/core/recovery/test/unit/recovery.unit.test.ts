import { describe, expect, it } from "vitest";

import { RecoveryService } from "../../src/recovery.js";

describe("RecoveryService", () => {
  it("tracks operation success lifecycle", async () => {
    const recovery = new RecoveryService();
    const wal = await recovery.beginOperation("trace-1", "message.execute", { id: 1 });
    await recovery.commitOperation(wal.id);

    const status = await recovery.status();
    expect(status.pendingWalCount).toBe(0);
  });

  it("moves failures to dead letter queue", async () => {
    const recovery = new RecoveryService();
    const wal = await recovery.beginOperation("trace-2", "message.execute", { id: 2 });

    await recovery.failOperation(
      wal.id,
      "trace-2",
      "message.execute",
      "Execution failed",
      { id: 2 }
    );

    const status = await recovery.status();
    expect(status.deadLetterCount).toBeGreaterThan(0);
    expect(status.healthy).toBe(false);
  });
});
