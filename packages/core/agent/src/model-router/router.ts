import { calculateDifficultyScore } from "./difficulty.js";
import { compressContext } from "../context/compression.js";

export interface ModelRouterDecision {
  model: string;
  difficultyScore: number;
  compressed: boolean;
  compressedContent: string;
  originalChars: number;
  compressedChars: number;
}

export interface ModelRouterOptions {
  lowModel?: string;
  mediumModel?: string;
  highModel?: string;
  compressionThresholdChars?: number;
  compressedMaxChars?: number;
}

export class ModelRouter {
  constructor(private readonly options: ModelRouterOptions = {}) { }

  pick(content: string): ModelRouterDecision {
    const compressionThreshold = this.options.compressionThresholdChars ?? 1600;
    const compression = compressContext(
      content,
      content.length >= compressionThreshold ? (this.options.compressedMaxChars ?? 1200) : content.length
    );
    const difficultyScore = calculateDifficultyScore(compression.content);

    if (difficultyScore >= 0.75) {
      return {
        model: this.options.highModel ?? "anthropic/claude-opus-4-6",
        difficultyScore,
        compressed: compression.compressed,
        compressedContent: compression.content,
        originalChars: compression.originalChars,
        compressedChars: compression.compressedChars
      };
    }

    if (difficultyScore >= 0.4) {
      return {
        model: this.options.mediumModel ?? "openai/gpt-5.2-2025-12-11",
        difficultyScore,
        compressed: compression.compressed,
        compressedContent: compression.content,
        originalChars: compression.originalChars,
        compressedChars: compression.compressedChars
      };
    }

    return {
      model: this.options.lowModel ?? "google/gemini-3.1-pro-preview",
      difficultyScore,
      compressed: compression.compressed,
      compressedContent: compression.content,
      originalChars: compression.originalChars,
      compressedChars: compression.compressedChars
    };
  }
}
