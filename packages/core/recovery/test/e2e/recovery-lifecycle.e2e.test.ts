import { describe, expect, it } from "vitest";

import { RecoveryService } from "../../src/recovery.js";

describe("Recovery E2E — full lifecycle", () => {
    it("begin → commit → status shows clean state", async () => {
        const recovery = new RecoveryService();
        const wal = await recovery.beginOperation("trace-e2e-1", "message.execute", { id: 1 });
        expect(wal.id).toBeTruthy();

        await recovery.commitOperation(wal.id);

        const status = await recovery.status();
        expect(status.pendingWalCount).toBe(0);
        expect(status.deadLetterCount).toBe(0);
        expect(status.healthy).toBe(true);
    });

    it("begin → fail → dead-letter → replay cycle", async () => {
        const recovery = new RecoveryService();
        const wal = await recovery.beginOperation("trace-e2e-2", "tool.execute", { tool: "ls" });

        await recovery.failOperation(
            wal.id,
            "trace-e2e-2",
            "tool.execute",
            "Sandbox timeout",
            { tool: "ls" }
        );

        let status = await recovery.status();
        expect(status.deadLetterCount).toBeGreaterThan(0);
        expect(status.healthy).toBe(false);

        // Replay the dead letter entries
        const dlqEntries = await recovery.listDeadLetters();
        expect(dlqEntries.length).toBeGreaterThan(0);

        for (const entry of dlqEntries) {
            await recovery.replayDeadLetter(entry.id);
        }
    });

    it("createCheckpoint stores state", async () => {
        const recovery = new RecoveryService();
        const checkpointId = await recovery.createCheckpoint({
            messages: 42,
            lastProcessed: "msg-100"
        });

        expect(checkpointId).toBeTruthy();

        // Verify via status — lastCheckpointAtMs should exist
        const status = await recovery.status();
        expect(status.lastCheckpointAtMs).toBeTruthy();
    });

    it("multiple concurrent operations are tracked independently", async () => {
        const recovery = new RecoveryService();

        const wal1 = await recovery.beginOperation("trace-concurrent-1", "task-a", {});
        const wal2 = await recovery.beginOperation("trace-concurrent-2", "task-b", {});
        const wal3 = await recovery.beginOperation("trace-concurrent-3", "task-c", {});

        await recovery.commitOperation(wal1.id);
        await recovery.failOperation(wal2.id, "trace-concurrent-2", "task-b", "failed", {});
        await recovery.commitOperation(wal3.id);

        const status = await recovery.status();
        expect(status.pendingWalCount).toBe(0);
        expect(status.deadLetterCount).toBe(1);
    });
});
