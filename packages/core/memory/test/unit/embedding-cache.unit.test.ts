import { describe, expect, it } from "vitest";

import { EmbeddingCache } from "../../src/embedding-cache.js";

describe("EmbeddingCache", () => {
  it("stores and returns a copy of the cached vector", () => {
    const cache = new EmbeddingCache({
      maxEntries: 10,
      ttlMs: 60_000
    });

    cache.set("text-embedding-3-small", "hello", [0.1, 0.2, 0.3], 1_000);
    const vector = cache.get("text-embedding-3-small", "hello", 1_500);

    expect(vector).toEqual([0.1, 0.2, 0.3]);
    if (!vector) {
      throw new Error("vector not found");
    }

    vector[0] = 999;
    expect(cache.get("text-embedding-3-small", "hello", 1_500)).toEqual([0.1, 0.2, 0.3]);
  });

  it("expires entries after ttl", () => {
    const cache = new EmbeddingCache({
      maxEntries: 10,
      ttlMs: 1_000
    });

    cache.set("text-embedding-3-small", "hello", [1], 5_000);
    expect(cache.get("text-embedding-3-small", "hello", 5_500)).toEqual([1]);
    expect(cache.get("text-embedding-3-small", "hello", 6_100)).toBeNull();
  });

  it("evicts least recently used entries when max size is exceeded", () => {
    const cache = new EmbeddingCache({
      maxEntries: 2,
      ttlMs: 60_000
    });

    cache.set("model", "a", [1], 1_000);
    cache.set("model", "b", [2], 1_001);
    expect(cache.get("model", "a", 1_002)).toEqual([1]);

    cache.set("model", "c", [3], 1_003);

    expect(cache.get("model", "a", 1_004)).toEqual([1]);
    expect(cache.get("model", "b", 1_004)).toBeNull();
    expect(cache.get("model", "c", 1_004)).toEqual([3]);
  });
});
