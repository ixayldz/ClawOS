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

async function createManager() {
    const root = await mkdtemp(join(tmpdir(), "clawos-mem-sec-"));
    createdDirs.push(root);
    return new MemoryManager(new FileMemoryStore(root), {
        maxEntriesPerSession: 10,
        maxCharsPerSession: 2000,
        maxSummaryChars: 500
    });
}

describe("Memory Security — workspace isolation", () => {
    it("workspace A cannot read workspace B memory", async () => {
        const manager = await createManager();

        await manager.append({
            workspaceId: "ws-secret",
            userId: "user-1",
            sessionId: "sess-1",
            channel: "webchat",
            role: "user",
            content: "confidential data in workspace A"
        });

        // Different workspace, same user/session
        const leaked = await manager.getSession({
            workspaceId: "ws-attacker",
            userId: "user-1",
            sessionId: "sess-1",
            channel: "webchat"
        });

        expect(leaked.entries).toHaveLength(0);
        expect(leaked.summary).toBeNull();
    });

    it("deleting workspace A memory does not affect workspace B", async () => {
        const manager = await createManager();
        const base = { userId: "user-shared", sessionId: "sess-shared", channel: "webchat" as const };

        await manager.append({ ...base, workspaceId: "ws-a", role: "user", content: "ws-a data" });
        await manager.append({ ...base, workspaceId: "ws-b", role: "user", content: "ws-b data" });

        await manager.delete({ ...base, workspaceId: "ws-a" });

        const wsA = await manager.getSession({ ...base, workspaceId: "ws-a" });
        const wsB = await manager.getSession({ ...base, workspaceId: "ws-b" });

        expect(wsA.entries).toHaveLength(0);
        expect(wsB.entries).toHaveLength(1);
        expect(wsB.entries[0]?.content).toBe("ws-b data");
    });

    it("channel isolation prevents cross-channel leakage", async () => {
        const manager = await createManager();
        const base = { workspaceId: "ws-iso", userId: "user-iso", sessionId: "sess-iso" };

        await manager.append({ ...base, channel: "webchat", role: "user", content: "webchat secret" });

        const slack = await manager.getSession({ ...base, channel: "slack" });
        expect(slack.entries).toHaveLength(0);
    });

    it("very large input does not crash the manager", async () => {
        const manager = await createManager();
        const largeContent = "x".repeat(50_000);

        await manager.append({
            workspaceId: "ws-large",
            userId: "user-large",
            sessionId: "sess-large",
            channel: "webchat",
            role: "user",
            content: largeContent
        });

        const session = await manager.getSession({
            workspaceId: "ws-large",
            userId: "user-large",
            sessionId: "sess-large",
            channel: "webchat"
        });

        // Should store (possibly truncated) without crashing
        expect(session.entries.length).toBeGreaterThanOrEqual(0);
    });
});
