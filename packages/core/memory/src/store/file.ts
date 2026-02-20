import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Channel } from "@clawos/shared-types";

import type {
  MemoryEntry,
  MemoryStore,
  SessionIdentifier,
  SessionListFilter,
  SessionMemorySnapshot
} from "../types.js";

type PersistedMemoryEvent =
  | {
      type: "entry";
      payload: MemoryEntry;
      createdAtMs: number;
    }
  | {
      type: "summary";
      payload: string;
      createdAtMs: number;
    };

const KNOWN_CHANNELS = new Set<Channel>([
  "webchat",
  "slack",
  "whatsapp",
  "telegram",
  "discord",
  "teams",
  "signal",
  "lark",
  "feishu"
]);

function encodePart(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decodePart(value: string): string | null {
  try {
    return Buffer.from(value, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

function getFileName(id: SessionIdentifier): string {
  return `${encodePart(id.workspaceId)}.${encodePart(id.channel)}.${encodePart(id.userId)}.${encodePart(id.sessionId)}.jsonl`;
}

function parseFileName(fileName: string): SessionIdentifier | null {
  if (!fileName.endsWith(".jsonl")) {
    return null;
  }

  const raw = fileName.slice(0, -6);
  const parts = raw.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const [workspacePart, channelPart, userPart, sessionPart] = parts;
  if (!workspacePart || !channelPart || !userPart || !sessionPart) {
    return null;
  }

  const workspaceId = decodePart(workspacePart);
  const decodedChannel = decodePart(channelPart);
  const userId = decodePart(userPart);
  const sessionId = decodePart(sessionPart);

  if (!workspaceId || !decodedChannel || !userId || !sessionId) {
    return null;
  }

  if (!KNOWN_CHANNELS.has(decodedChannel as Channel)) {
    return null;
  }

  return {
    workspaceId,
    channel: decodedChannel as Channel,
    userId,
    sessionId
  };
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}

export class FileMemoryStore implements MemoryStore {
  constructor(private readonly rootDir: string) {}

  async appendEntry(entry: MemoryEntry): Promise<void> {
    const event: PersistedMemoryEvent = {
      type: "entry",
      payload: entry,
      createdAtMs: entry.createdAtMs
    };
    await this.appendEvent(
      {
        workspaceId: entry.workspaceId,
        userId: entry.userId,
        sessionId: entry.sessionId,
        channel: entry.channel
      },
      event
    );
  }

  async appendSummary(
    id: SessionIdentifier,
    summary: string,
    updatedAtMs: number
  ): Promise<void> {
    const event: PersistedMemoryEvent = {
      type: "summary",
      payload: summary,
      createdAtMs: updatedAtMs
    };
    await this.appendEvent(id, event);
  }

  async readSession(id: SessionIdentifier): Promise<SessionMemorySnapshot | null> {
    const path = this.getFilePath(id);
    try {
      const raw = await readFile(path, "utf8");
      const lines = raw
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      const entries: MemoryEntry[] = [];
      let summary: string | null = null;
      let updatedAtMs = 0;

      for (const line of lines) {
        let event: PersistedMemoryEvent;
        try {
          event = JSON.parse(line) as PersistedMemoryEvent;
        } catch {
          continue;
        }

        if (event.type === "entry") {
          entries.push(event.payload);
          updatedAtMs = Math.max(updatedAtMs, event.payload.createdAtMs);
        } else if (event.type === "summary") {
          summary = event.payload;
          updatedAtMs = Math.max(updatedAtMs, event.createdAtMs);
        }
      }

      if (entries.length === 0 && !summary) {
        return null;
      }

      entries.sort((a, b) => a.createdAtMs - b.createdAtMs);
      return {
        ...id,
        summary,
        entries,
        updatedAtMs
      };
    } catch (error) {
      if (isMissingFileError(error)) {
        return null;
      }

      throw error;
    }
  }

  async listSessionsByUser(filter: SessionListFilter): Promise<SessionIdentifier[]> {
    const files = await this.listSessionFiles();
    const sessions = files
      .map(parseFileName)
      .filter((entry): entry is SessionIdentifier => entry !== null)
      .filter((entry) => entry.workspaceId === filter.workspaceId)
      .filter((entry) => entry.userId === filter.userId)
      .filter((entry) => (filter.channel ? entry.channel === filter.channel : true))
      .filter((entry) => (filter.sessionId ? entry.sessionId === filter.sessionId : true));

    sessions.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
    return sessions;
  }

  async deleteSession(id: SessionIdentifier): Promise<boolean> {
    const path = this.getFilePath(id);
    try {
      await rm(path, { force: false });
      return true;
    } catch (error) {
      if (isMissingFileError(error)) {
        return false;
      }

      throw error;
    }
  }

  async deleteUserMemory(workspaceId: string, userId: string, channel?: Channel): Promise<number> {
    const sessions = await this.listSessionsByUser({
      workspaceId,
      userId,
      ...(channel ? { channel } : {})
    });

    let deletedCount = 0;
    for (const session of sessions) {
      const deleted = await this.deleteSession(session);
      if (deleted) {
        deletedCount += 1;
      }
    }

    return deletedCount;
  }

  private async appendEvent(id: SessionIdentifier, event: PersistedMemoryEvent): Promise<void> {
    await mkdir(this.rootDir, { recursive: true });
    const path = this.getFilePath(id);
    const line = `${JSON.stringify(event)}\n`;
    await writeFile(path, line, {
      encoding: "utf8",
      flag: "a"
    });
  }

  private getFilePath(id: SessionIdentifier): string {
    return join(this.rootDir, getFileName(id));
  }

  private async listSessionFiles(): Promise<string[]> {
    try {
      return await readdir(this.rootDir);
    } catch (error) {
      if (isMissingFileError(error)) {
        return [];
      }

      throw error;
    }
  }
}
