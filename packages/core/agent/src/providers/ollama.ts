import type { CompletionInput, CompletionOutput, LlmProvider } from "./base.js";
import { postJson, sanitizeBaseUrl } from "./http.js";
import { SystemPromptHardener } from "../security/system-prompt-hardener.js";

export interface OllamaProviderOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  apiKey?: string;
}

interface OllamaResponsePayload {
  model?: string;
  response?: string;
  output_text?: string;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  message?: {
    content?: string;
  };
}

function normalizeModel(model: string): string {
  return model.startsWith("ollama/") ? model.slice("ollama/".length) : model;
}

function extractText(payload: OllamaResponsePayload): string | null {
  if (typeof payload.output_text === "string" && payload.output_text.trim().length > 0) {
    return payload.output_text.trim();
  }

  if (typeof payload.response === "string" && payload.response.trim().length > 0) {
    return payload.response.trim();
  }

  if (typeof payload.message?.content === "string" && payload.message.content.trim().length > 0) {
    return payload.message.content.trim();
  }

  return null;
}

export class OllamaProvider implements LlmProvider {
  readonly name = "ollama";
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly apiKey: string | undefined;
  private readonly promptHardener: SystemPromptHardener;

  constructor(options: OllamaProviderOptions = {}) {
    this.baseUrl = sanitizeBaseUrl(
      options.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
      "http://127.0.0.1:11434"
    );
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl;
    this.apiKey = options.apiKey ?? process.env.OLLAMA_API_KEY;
    this.promptHardener = new SystemPromptHardener();
  }

  async complete(input: CompletionInput): Promise<CompletionOutput> {
    const hardened = this.promptHardener.hardenCompletionInput(input);
    const headers: Record<string, string> = {
      "content-type": "application/json"
    };
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }

    const model = normalizeModel(input.model);
    const { payload, requestId } = await postJson<OllamaResponsePayload>({
      baseUrl: this.baseUrl,
      path: "/api/generate",
      headers,
      body: {
        model,
        prompt: hardened.prompt,
        stream: false,
        system: hardened.systemPrompt,
        ...(typeof input.temperature === "number"
          ? {
              options: {
                temperature: input.temperature
              }
            }
          : {})
      },
      ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
      timeoutMs: input.timeoutMs ?? this.timeoutMs
    });

    const text = extractText(payload);
    if (!text) {
      throw new Error("Ollama response did not include generated text");
    }

    const inputTokens =
      typeof payload.prompt_eval_count === "number" ? payload.prompt_eval_count : undefined;
    const outputTokens = typeof payload.eval_count === "number" ? payload.eval_count : undefined;
    const usage = buildUsage(inputTokens, outputTokens);

    return {
      text,
      model: payload.model ?? model,
      provider: this.name,
      ...(payload.done_reason ? { finishReason: payload.done_reason } : {}),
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

function buildUsage(inputTokens: number | undefined, outputTokens: number | undefined):
  | {
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
    }
  | undefined {
  const usage = {
    ...(typeof inputTokens === "number" ? { inputTokens } : {}),
    ...(typeof outputTokens === "number" ? { outputTokens } : {}),
    ...(typeof inputTokens === "number" && typeof outputTokens === "number"
      ? { totalTokens: inputTokens + outputTokens }
      : {})
  };

  return Object.keys(usage).length > 0 ? usage : undefined;
}
