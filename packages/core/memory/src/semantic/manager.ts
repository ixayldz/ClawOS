import { EmbeddingCache } from "../embedding-cache.js";
import type { EmbeddingCacheOptions } from "../embedding-cache.js";
import { HashSemanticEmbedder } from "./embedder.js";
import type {
  SemanticAddInput,
  SemanticCandidate,
  SemanticEmbedder,
  SemanticMemoryRecord,
  SemanticSearchInput,
  SemanticStore
} from "./types.js";

export interface SemanticMemoryManagerOptions {
  embedder?: SemanticEmbedder;
  cacheOptions?: EmbeddingCacheOptions;
  defaultTopK?: number;
  ragMaxChars?: number;
}

export interface RagContextResult {
  context: string;
  matches: SemanticCandidate[];
}

function normalize(value: number | undefined, fallback: number, min: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return Math.max(min, Math.floor(value));
}

function trimToLimit(input: string, maxChars: number): string {
  if (input.length <= maxChars) {
    return input;
  }

  return `${input.slice(0, Math.max(0, maxChars - 24)).trimEnd()} ...[truncated]`;
}

function scoreLabel(score: number): string {
  return score.toFixed(3);
}

export class SemanticMemoryManager {
  private readonly embedder: SemanticEmbedder;
  private readonly cache: EmbeddingCache;
  private readonly defaultTopK: number;
  private readonly ragMaxChars: number;

  constructor(
    private readonly store: SemanticStore,
    options: SemanticMemoryManagerOptions = {}
  ) {
    this.embedder = options.embedder ?? new HashSemanticEmbedder();
    this.cache = new EmbeddingCache(options.cacheOptions);
    this.defaultTopK = normalize(options.defaultTopK, 5, 1);
    this.ragMaxChars = normalize(options.ragMaxChars, 1800, 256);
  }

  async remember(input: SemanticAddInput): Promise<SemanticMemoryRecord> {
    const content = input.content.trim();
    if (!content) {
      throw new Error("Semantic memory content cannot be empty");
    }

    const createdAtMs = input.createdAtMs ?? Date.now();
    const vector = await this.embed(content);
    return this.store.add({
      workspaceId: input.workspaceId,
      userId: input.userId,
      ...(input.channel ? { channel: input.channel } : {}),
      content,
      vector,
      ...(input.metadata ? { metadata: input.metadata } : {}),
      createdAtMs
    });
  }

  async search(input: SemanticSearchInput): Promise<SemanticCandidate[]> {
    const query = input.query.trim();
    if (!query) {
      return [];
    }

    const vector = await this.embed(query);
    const topK = normalize(input.topK, this.defaultTopK, 1);

    return this.store.search({
      workspaceId: input.workspaceId,
      userId: input.userId,
      ...(input.channel ? { channel: input.channel } : {}),
      vector,
      topK
    });
  }

  async buildRagContext(input: SemanticSearchInput): Promise<RagContextResult> {
    const matches = await this.search(input);
    if (matches.length === 0) {
      return {
        context: "",
        matches
      };
    }

    const lines = matches.map((match, index) => {
      const channelTag = match.channel ? `[${match.channel}]` : "[shared]";
      return `${index + 1}. ${channelTag} (score=${scoreLabel(match.score)}): ${match.content}`;
    });
    const context = trimToLimit(lines.join("\n"), this.ragMaxChars);

    return {
      context,
      matches
    };
  }

  private async embed(input: string): Promise<number[]> {
    const cached = this.cache.get(this.embedder.model, input);
    if (cached) {
      return cached;
    }

    const vector = await this.embedder.embed(input);
    this.cache.set(this.embedder.model, input, vector);
    return vector;
  }
}
