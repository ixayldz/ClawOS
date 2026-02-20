import { describe, expect, it } from "vitest";

import { buildFailoverChain, executeCompletionWithFailover, FailoverExecutionError } from "../../src/model-router/failover.js";
import type { LlmProvider } from "../../src/providers/base.js";
import { ProviderRequestError } from "../../src/providers/http.js";

describe("failover runner", () => {
  it("builds default chain when no model list is provided", () => {
    const chain = buildFailoverChain([]);
    expect(chain.primary).toBe("openai/gpt-5.2-2025-12-11");
    expect(chain.fallbacks).toContain("anthropic/claude-opus-4-6");
  });

  it("uses fallback model when primary provider fails", async () => {
    const providers: Record<string, LlmProvider> = {
      openai: {
        name: "openai",
        complete: async () => {
          throw new ProviderRequestError("OpenAI unavailable", {
            statusCode: 503,
            transient: true
          });
        }
      },
      anthropic: {
        name: "anthropic",
        complete: async (input) => ({
          text: `ok:${input.model}`,
          model: input.model,
          provider: "anthropic"
        })
      }
    };

    const result = await executeCompletionWithFailover(
      {
        prompt: "Hello",
        model: "openai/gpt-4o-mini"
      },
      ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4-6"],
      providers
    );

    expect(result.usedProvider).toBe("anthropic");
    expect(result.usedModel).toBe("anthropic/claude-sonnet-4-6");
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0]?.provider).toBe("openai");
    expect(result.attempts[0]?.retryable).toBe(true);
  });

  it("throws aggregated error when all attempts fail", async () => {
    const providers: Record<string, LlmProvider> = {
      openai: {
        name: "openai",
        complete: async () => {
          throw new Error("openai failed");
        }
      }
    };

    await expect(
      executeCompletionWithFailover(
        {
          prompt: "Hello",
          model: "openai/gpt-4o-mini"
        },
        ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4-6"],
        providers
      )
    ).rejects.toBeInstanceOf(FailoverExecutionError);
  });
});
