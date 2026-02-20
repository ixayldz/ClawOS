import type { Channel } from "@clawos/shared-types";

export interface SemanticMemoryRecord {
  id: string;
  workspaceId: string;
  userId: string;
  channel?: Channel;
  content: string;
  metadata?: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
  score?: number;
}

export interface SemanticAddInput {
  workspaceId: string;
  userId: string;
  channel?: Channel;
  content: string;
  metadata?: Record<string, unknown>;
  createdAtMs?: number;
}

export interface SemanticSearchInput {
  workspaceId: string;
  userId: string;
  channel?: Channel;
  query: string;
  topK?: number;
}

export interface SemanticCandidate extends SemanticMemoryRecord {
  vector: number[];
  score: number;
}

export interface SemanticStoreInsert {
  workspaceId: string;
  userId: string;
  channel?: Channel;
  content: string;
  vector: number[];
  metadata?: Record<string, unknown>;
  createdAtMs: number;
}

export interface SemanticStoreSearch {
  workspaceId: string;
  userId: string;
  channel?: Channel;
  vector: number[];
  topK: number;
}

export interface SemanticStore {
  add(input: SemanticStoreInsert): Promise<SemanticMemoryRecord>;
  search(input: SemanticStoreSearch): Promise<SemanticCandidate[]>;
}

export interface SemanticEmbedder {
  model: string;
  dimensions: number;
  embed(text: string): Promise<number[]>;
}
