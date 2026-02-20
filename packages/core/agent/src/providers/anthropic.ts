import type { CompletionInput, CompletionOutput, LlmProvider } from "./base.js";
import { postJson, ProviderConfigError, sanitizeBaseUrl } from "./http.js";
import { SystemPromptHardener } from "../security/system-prompt-hardener.js";

export interface AnthropicProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  apiVersion?: string;
}

interface AnthropicMessageBlock {
  type?: string;
  text?: string;
}

interface AnthropicResponsePayload {
  model?: string;
  stop_reason?: string;
  content?: AnthropicMessageBlock[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

function extractText(blocks: AnthropicMessageBlock[] | undefined): string | null {
  if (!blocks || blocks.length === 0) {
    return null;
  }

  const text = blocks
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text ?? "")
    .join("")
    .trim();

  return text.length > 0 ? text : null;
}

export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic";
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly apiVersion: string;
  private readonly promptHardener: SystemPromptHardener;

  constructor(options: AnthropicProviderOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
    this.baseUrl = sanitizeBaseUrl(
      options.baseUrl ?? process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com",
      "https://api.anthropic.com"
    );
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl;
    this.apiVersion = options.apiVersion ?? process.env.ANTHROPIC_VERSION ?? "2023-06-01";
    this.promptHardener = new SystemPromptHardener();
  }

  async complete(input: CompletionInput): Promise<CompletionOutput> {
    if (!this.apiKey) {
      throw new ProviderConfigError("ANTHROPIC_API_KEY is required for Anthropic provider");
    }
    const hardened = this.promptHardener.hardenCompletionInput(input);

    const { payload, requestId } = await postJson<AnthropicResponsePayload>({
      baseUrl: this.baseUrl,
      path: "/v1/messages",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": this.apiVersion
      },
      body: {
        model: input.model,
        max_tokens: input.maxTokens ?? 1024,
        ...(typeof input.temperature === "number" ? { temperature: input.temperature } : {}),
        system: hardened.systemPrompt,
        messages: [
          {
            role: "user",
            content: hardened.prompt
          }
        ]
      },
      ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
      timeoutMs: input.timeoutMs ?? this.timeoutMs
    });

    const text = extractText(payload.content);
    if (!text) {
      throw new ProviderConfigError("Anthropic response did not include text content");
    }
    const usage = buildUsage(payload.usage);

    return {
      text,
      model: payload.model ?? input.model,
      provider: this.name,
      ...(payload.stop_reason ? { finishReason: payload.stop_reason } : {}),
      ...(usage ? { usage } : {}),
      ...(requestId
        ? {
            raw: {
              requestId
            }
          }
        : {})
    };
  }
}

function buildUsage(usage: AnthropicResponsePayload["usage"]):
  | {
      inputTokens?: number;
      outputTokens?: number;
    }
  | undefined {
  if (!usage) {
    return undefined;
  }

  const normalized = {
    ...(typeof usage.input_tokens === "number" ? { inputTokens: usage.input_tokens } : {}),
    ...(typeof usage.output_tokens === "number" ? { outputTokens: usage.output_tokens } : {})
  };

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}
