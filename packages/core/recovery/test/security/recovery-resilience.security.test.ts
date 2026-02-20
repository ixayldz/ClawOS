import { describe, expect, it } from "vitest";

import { RecoveryService } from "../../src/recovery.js";

describe("Recovery Security — resilience and isolation", () => {
    it("committing a non-existent WAL id does not crash", async () => {
        const recovery = new RecoveryService();
        // Should not throw, just no-op or return null gracefully
        const result = await recovery.commitOperation("non-existent-wal-id-12345");
        expect(result).toBeNull();
    });

    it("replaying a non-existent dead-letter does not crash", async () => {
        const recovery = new RecoveryService();
        const result = await recovery.replayDeadLetter("non-existent-dl-id");
        expect(result).toBeNull();
    });

    it("dead-letter queue tracks all entries under flood", async () => {
        const recovery = new RecoveryService();

        // Create many failed operations to simulate DLQ flood
        for (let i = 0; i < 50; i++) {
            const wal = await recovery.beginOperation(
                `trace-flood-${i}`,
                "flood.test",
                { index: i }
            );

            await recovery.failOperation(
                wal.id,
                `trace-flood-${i}`,
                "flood.test",
                `Error ${i}`,
                { index: i }
            );
        }

        const status = await recovery.status();
        // All 50 should be tracked (no silent drops)
        expect(status.deadLetterCount).toBe(50);
        expect(status.healthy).toBe(false);
    });

    it("WAL entries with edge-case payloads do not corrupt state", async () => {
        const recovery = new RecoveryService();
        const edgeCasePayloads = [
            {},
            { nested: { deep: { value: true } } },
            { array: [1, 2, 3] },
            { unicode: "こんにちは世界" },
            { empty: "" }
        ];

        for (const payload of edgeCasePayloads) {
            const wal = await recovery.beginOperation(
                "trace-edge",
                "test.edge",
                payload
            );
            await recovery.commitOperation(wal.id);
        }

        const status = await recovery.status();
        expect(status.pendingWalCount).toBe(0);
        expect(status.healthy).toBe(true);
    });

    it("watchdog heartbeat keeps service healthy", async () => {
        const recovery = new RecoveryService();
        recovery.heartbeat();

        const status = await recovery.status();
        expect(status.healthy).toBe(true);
        expect(status.lastHeartbeatAtMs).toBeTruthy();
    });
});
