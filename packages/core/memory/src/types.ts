import type { Channel } from "@clawos/shared-types";

export type MemoryRole = "user" | "assistant" | "system";

export interface MemoryEntry {
  id: string;
  workspaceId: string;
  userId: string;
  sessionId: string;
  channel: Channel;
  role: MemoryRole;
  content: string;
  createdAtMs: number;
}

export interface SessionIdentifier {
  workspaceId: string;
  userId: string;
  sessionId: string;
  channel: Channel;
}

export interface SessionMemorySnapshot extends SessionIdentifier {
  summary: string | null;
  entries: MemoryEntry[];
  updatedAtMs: number;
}

export interface MemoryAppendInput extends SessionIdentifier {
  role: MemoryRole;
  content: string;
  createdAtMs?: number;
}

export interface SessionListFilter {
  workspaceId: string;
  userId: string;
  channel?: Channel;
  sessionId?: string;
}

export interface MemoryListFilter extends SessionListFilter {
  limit?: number;
}

export interface MemoryDeleteFilter {
  workspaceId: string;
  userId: string;
  channel?: Channel;
  sessionId?: string;
}

export interface MemoryStore {
  appendEntry(entry: MemoryEntry): Promise<void>;
  appendSummary(
    id: SessionIdentifier,
    summary: string,
    updatedAtMs: number
  ): Promise<void>;
  readSession(id: SessionIdentifier): Promise<SessionMemorySnapshot | null>;
  listSessionsByUser(filter: SessionListFilter): Promise<SessionIdentifier[]>;
  deleteSession(id: SessionIdentifier): Promise<boolean>;
  deleteUserMemory(workspaceId: string, userId: string, channel?: Channel): Promise<number>;
}
