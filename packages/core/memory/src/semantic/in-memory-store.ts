import type { SemanticCandidate, SemanticMemoryRecord, SemanticStore, SemanticStoreInsert, SemanticStoreSearch } from "./types.js";
import { cosineSimilarity } from "./math.js";

interface StoredSemanticMemory extends SemanticMemoryRecord {
  vector: number[];
}

function createId(): string {
  return `sem_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

export class InMemorySemanticStore implements SemanticStore {
  private readonly records: StoredSemanticMemory[] = [];

  async add(input: SemanticStoreInsert): Promise<SemanticMemoryRecord> {
    const now = input.createdAtMs;
    const record: StoredSemanticMemory = {
      id: createId(),
      workspaceId: input.workspaceId,
      userId: input.userId,
      ...(input.channel ? { channel: input.channel } : {}),
      content: input.content,
      ...(input.metadata ? { metadata: input.metadata } : {}),
      createdAtMs: now,
      updatedAtMs: now,
      vector: [...input.vector]
    };

    this.records.push(record);
    return this.toRecord(record);
  }

  async search(input: SemanticStoreSearch): Promise<SemanticCandidate[]> {
    const candidates = this.records
      .filter((record) => record.workspaceId === input.workspaceId)
      .filter((record) => record.userId === input.userId)
      .filter((record) => (input.channel ? record.channel === input.channel : true))
      .map((record) => ({
        ...this.toRecord(record),
        vector: [...record.vector],
        score: cosineSimilarity(record.vector, input.vector)
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, input.topK);

    return candidates;
  }

  private toRecord(record: StoredSemanticMemory): SemanticMemoryRecord {
    return {
      id: record.id,
      workspaceId: record.workspaceId,
      userId: record.userId,
      ...(record.channel ? { channel: record.channel } : {}),
      content: record.content,
      ...(record.metadata ? { metadata: record.metadata } : {}),
      createdAtMs: record.createdAtMs,
      updatedAtMs: record.updatedAtMs
    };
  }
}
