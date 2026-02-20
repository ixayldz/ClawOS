import type { CompletionInput, CompletionOutput, LlmProvider } from "../providers/base.js";
import { isRetryableProviderError } from "../providers/http.js";

export interface FailoverDecision {
  primary: string;
  fallbacks: string[];
}

export interface FailoverAttempt {
  model: string;
  provider: string;
  error: string;
  retryable: boolean;
}

export interface FailoverExecutionResult {
  output: CompletionOutput;
  usedModel: string;
  usedProvider: string;
  attempts: FailoverAttempt[];
}

function providerNameFromModel(model: string): string {
  const [name] = model.split("/", 1);
  const normalized = name?.trim().toLowerCase();
  if (!normalized) {
    return "openai";
  }

  return normalized;
}

export function buildFailoverChain(models: string[]): FailoverDecision {
  if (models.length === 0) {
    return {
      primary: "openai/gpt-5.2-2025-12-11",
      fallbacks: ["anthropic/claude-opus-4-6", "google/gemini-3.1-pro-preview"]
    };
  }

  const [primary, ...fallbacks] = models;
  return {
    primary: primary ?? "openai/gpt-5.2-2025-12-11",
    fallbacks
  };
}

export class FailoverExecutionError extends Error {
  readonly attempts: FailoverAttempt[];

  constructor(message: string, attempts: FailoverAttempt[]) {
    super(message);
    this.name = "FailoverExecutionError";
    this.attempts = attempts;
  }
}

export async function executeCompletionWithFailover(
  input: CompletionInput,
  models: string[],
  providers: Record<string, LlmProvider>
): Promise<FailoverExecutionResult> {
  const chain = buildFailoverChain(models);
  const queue = [chain.primary, ...chain.fallbacks];
  const attempts: FailoverAttempt[] = [];

  for (const model of queue) {
    const providerName = providerNameFromModel(model);
    const provider = providers[providerName];
    if (!provider) {
      attempts.push({
        model,
        provider: providerName,
        error: `Provider '${providerName}' is not registered`,
        retryable: false
      });
      continue;
    }

    try {
      const output = await provider.complete({
        ...input,
        model
      });

      return {
        output,
        usedModel: model,
        usedProvider: provider.name,
        attempts
      };
    } catch (error) {
      attempts.push({
        model,
        provider: provider.name,
        error: error instanceof Error ? error.message : "Provider execution failed",
        retryable: isRetryableProviderError(error)
      });
    }
  }

  throw new FailoverExecutionError("All model/provider attempts failed", attempts);
}
