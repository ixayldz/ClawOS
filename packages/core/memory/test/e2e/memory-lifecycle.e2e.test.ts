import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { MemoryManager } from "../../src/manager.js";
import { FileMemoryStore } from "../../src/store/file.js";

const createdDirs: string[] = [];

afterEach(async () => {
    await Promise.all(
        createdDirs.splice(0, createdDirs.length).map((path) =>
            rm(path, { recursive: true, force: true })
        )
    );
});

async function createManager(opts?: { maxEntries?: number; maxChars?: number }) {
    const root = await mkdtemp(join(tmpdir(), "clawos-mem-e2e-"));
    createdDirs.push(root);
    return new MemoryManager(new FileMemoryStore(root), {
        maxEntriesPerSession: opts?.maxEntries ?? 5,
        maxCharsPerSession: opts?.maxChars ?? 400,
        maxSummaryChars: 300
    });
}

describe("Memory E2E — full lifecycle", () => {
    it("append → read → overflow → summary → delete round-trip", async () => {
        const manager = await createManager({ maxEntries: 3, maxChars: 200 });
        const ctx = {
            workspaceId: "ws-e2e",
            userId: "user-e2e",
            sessionId: "sess-e2e",
            channel: "webchat" as const
        };

        // Append phase
        for (let i = 0; i < 6; i++) {
            await manager.append({
                ...ctx,
                role: "user",
                content: `message-${i} padding text to fill up the char limit quickly`
            });
        }

        // Read phase — should have overflow summary
        const session = await manager.getSession(ctx);
        expect(session.entries.length).toBeLessThanOrEqual(3);
        expect(session.summary).toBeTruthy();

        // Delete phase
        const deleted = await manager.delete(ctx);
        expect(deleted).toBeGreaterThanOrEqual(1);

        // Verify deletion
        const afterDelete = await manager.getSession(ctx);
        expect(afterDelete.entries).toHaveLength(0);
        expect(afterDelete.summary).toBeNull();
    });

    it("cross-session persistence survives manager restart", async () => {
        const root = await mkdtemp(join(tmpdir(), "clawos-mem-e2e-persist-"));
        createdDirs.push(root);
        const store = new FileMemoryStore(root);
        const ctx = {
            workspaceId: "ws-persist",
            userId: "user-persist",
            sessionId: "sess-persist",
            channel: "slack" as const
        };

        const m1 = new MemoryManager(store);
        await m1.append({ ...ctx, role: "user", content: "before restart" });

        // Simulate restart — new manager, same store
        const m2 = new MemoryManager(store);
        const session = await m2.getSession(ctx);
        expect(session.entries).toHaveLength(1);
        expect(session.entries[0]?.content).toBe("before restart");
    });

    it("multi-channel same user keeps entries separate", async () => {
        const manager = await createManager();
        const base = { workspaceId: "ws-multi", userId: "user-multi", sessionId: "sess-multi" };

        await manager.append({ ...base, channel: "webchat", role: "user", content: "webchat msg" });
        await manager.append({ ...base, channel: "slack", role: "user", content: "slack msg" });

        const webchat = await manager.getSession({ ...base, channel: "webchat" });
        const slack = await manager.getSession({ ...base, channel: "slack" });

        expect(webchat.entries).toHaveLength(1);
        expect(webchat.entries[0]?.content).toBe("webchat msg");
        expect(slack.entries).toHaveLength(1);
        expect(slack.entries[0]?.content).toBe("slack msg");
    });
});
