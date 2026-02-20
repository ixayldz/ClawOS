import { createHash } from "node:crypto";

export interface EmbeddingCacheEntry {
  vector: number[];
  createdAtMs: number;
  expiresAtMs: number;
}

export interface EmbeddingCacheOptions {
  maxEntries?: number;
  ttlMs?: number;
}

const DEFAULT_MAX_ENTRIES = 5000;
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24;

function normalize(value: number | undefined, fallback: number, min: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return Math.max(min, Math.floor(value));
}

function keyFor(model: string, input: string): string {
  const hash = createHash("sha256")
    .update(`${model}\n${input}`, "utf8")
    .digest("hex");
  return `${model}:${hash}`;
}

export class EmbeddingCache {
  private readonly store = new Map<string, EmbeddingCacheEntry>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(options: EmbeddingCacheOptions = {}) {
    this.maxEntries = normalize(options.maxEntries, DEFAULT_MAX_ENTRIES, 1);
    this.ttlMs = normalize(options.ttlMs, DEFAULT_TTL_MS, 1000);
  }

  get(model: string, input: string, nowMs = Date.now()): number[] | null {
    const key = keyFor(model, input);
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }

    if (entry.expiresAtMs <= nowMs) {
      this.store.delete(key);
      return null;
    }

    // Refresh recency for LRU behavior.
    this.store.delete(key);
    this.store.set(key, entry);
    return [...entry.vector];
  }

  set(model: string, input: string, vector: number[], nowMs = Date.now()): void {
    const key = keyFor(model, input);
    const entry: EmbeddingCacheEntry = {
      vector: [...vector],
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs
    };

    if (this.store.has(key)) {
      this.store.delete(key);
    }

    this.store.set(key, entry);
    this.evictExpired(nowMs);
    this.evictOverflow();
  }

  delete(model: string, input: string): boolean {
    const key = keyFor(model, input);
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(nowMs = Date.now()): number {
    this.evictExpired(nowMs);
    return this.store.size;
  }

  private evictExpired(nowMs: number): void {
    for (const [key, entry] of this.store.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.store.delete(key);
      }
    }
  }

  private evictOverflow(): void {
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (!oldestKey) {
        return;
      }

      this.store.delete(oldestKey);
    }
  }
}
