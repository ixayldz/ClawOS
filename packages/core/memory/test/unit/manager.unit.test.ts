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
  const root = await mkdtemp(join(tmpdir(), "clawos-memory-"));
  createdDirs.push(root);
  return new MemoryManager(new FileMemoryStore(root), {
    maxEntriesPerSession: 3,
    maxCharsPerSession: 160,
    maxSummaryChars: 300
  });
}

describe("MemoryManager", () => {
  it("stores and reads session memory", async () => {
    const manager = await createManager();
    await manager.append({
      workspaceId: "workspace-a",
      userId: "user-1",
      sessionId: "session-1",
      channel: "webchat",
      role: "user",
      content: "Draft an invoice follow-up"
    });

    const session = await manager.getSession({
      workspaceId: "workspace-a",
      userId: "user-1",
      sessionId: "session-1",
      channel: "webchat"
    });

    expect(session.entries).toHaveLength(1);
    expect(session.entries[0]?.content).toContain("invoice");
    expect(session.summary).toBeNull();
  });

  it("applies sliding window and keeps summary for overflowed messages", async () => {
    const manager = await createManager();

    for (let index = 0; index < 6; index += 1) {
      await manager.append({
        workspaceId: "workspace-a",
        userId: "user-1",
        sessionId: "session-overflow",
        channel: "webchat",
        role: "user",
        content: `message-${index} with enough text to exceed limits quickly`
      });
    }

    const session = await manager.getSession({
      workspaceId: "workspace-a",
      userId: "user-1",
      sessionId: "session-overflow",
      channel: "webchat"
    });

    expect(session.entries.length).toBeLessThanOrEqual(3);
    expect(session.summary).toContain("Summarized");
  });

  it("persists cross-session memory on disk", async () => {
    const root = await mkdtemp(join(tmpdir(), "clawos-memory-"));
    createdDirs.push(root);
    const store = new FileMemoryStore(root);
    const managerA = new MemoryManager(store);
    const managerB = new MemoryManager(store);

    await managerA.append({
      workspaceId: "workspace-a",
      userId: "user-2",
      sessionId: "session-persisted",
      channel: "slack",
      role: "user",
      content: "remember this"
    });

    const fromSecondManager = await managerB.getSession({
      workspaceId: "workspace-a",
      userId: "user-2",
      sessionId: "session-persisted",
      channel: "slack"
    });

    expect(fromSecondManager.entries).toHaveLength(1);
    expect(fromSecondManager.entries[0]?.content).toBe("remember this");
  });

  it("deletes session memory and user memory", async () => {
    const manager = await createManager();
    await manager.append({
      workspaceId: "workspace-a",
      userId: "user-3",
      sessionId: "session-a",
      channel: "webchat",
      role: "user",
      content: "session a"
    });
    await manager.append({
      workspaceId: "workspace-a",
      userId: "user-3",
      sessionId: "session-b",
      channel: "slack",
      role: "user",
      content: "session b"
    });

    const deletedOne = await manager.delete({
      workspaceId: "workspace-a",
      userId: "user-3",
      sessionId: "session-a",
      channel: "webchat"
    });
    expect(deletedOne).toBe(1);

    const deletedRemaining = await manager.delete({
      workspaceId: "workspace-a",
      userId: "user-3"
    });
    expect(deletedRemaining).toBeGreaterThanOrEqual(1);
  });

  it("isolates same user/session across workspaces", async () => {
    const manager = await createManager();
    await manager.append({
      workspaceId: "workspace-a",
      userId: "user-4",
      sessionId: "session-shared",
      channel: "webchat",
      role: "user",
      content: "workspace a memory"
    });
    await manager.append({
      workspaceId: "workspace-b",
      userId: "user-4",
      sessionId: "session-shared",
      channel: "webchat",
      role: "user",
      content: "workspace b memory"
    });

    const a = await manager.getSession({
      workspaceId: "workspace-a",
      userId: "user-4",
      sessionId: "session-shared",
      channel: "webchat"
    });
    const b = await manager.getSession({
      workspaceId: "workspace-b",
      userId: "user-4",
      sessionId: "session-shared",
      channel: "webchat"
    });

    expect(a.entries).toHaveLength(1);
    expect(a.entries[0]?.content).toBe("workspace a memory");
    expect(b.entries).toHaveLength(1);
    expect(b.entries[0]?.content).toBe("workspace b memory");
  });
});
