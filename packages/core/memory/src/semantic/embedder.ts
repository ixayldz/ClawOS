import type { SemanticEmbedder } from "./types.js";

function normalizeVector(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (magnitude === 0) {
    return vector;
  }

  return vector.map((value) => value / magnitude);
}

export class HashSemanticEmbedder implements SemanticEmbedder {
  readonly model = "hash-embedding-v1";
  readonly dimensions: number;

  constructor(dimensions = 64) {
    this.dimensions = Math.max(8, Math.floor(dimensions));
  }

  async embed(text: string): Promise<number[]> {
    const vector = new Array<number>(this.dimensions).fill(0);
    const normalized = text.toLowerCase().trim();
    const tokens = normalized.split(/\s+/).filter((token) => token.length > 0);

    if (tokens.length === 0) {
      return vector;
    }

    for (const token of tokens) {
      let hash = 2166136261;
      for (let index = 0; index < token.length; index += 1) {
        hash ^= token.charCodeAt(index) ?? 0;
        hash = Math.imul(hash, 16777619);
      }

      const bucket = Math.abs(hash) % this.dimensions;
      vector[bucket] = (vector[bucket] ?? 0) + 1;
    }

    return normalizeVector(vector);
  }
}
