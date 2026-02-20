import type { CompletionInput, CompletionOutput, LlmProvider } from "./base.js";
import { postJson, ProviderConfigError, sanitizeBaseUrl } from "./http.js";
import { SystemPromptHardener } from "../security/system-prompt-hardener.js";

export interface OpenAIProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  organization?: string;
  project?: string;
}

interface OpenAIResponsePayload {
  model?: string;
  output_text?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  };
}

function extractOutputText(payload: OpenAIResponsePayload): string | null {
  if (typeof payload.output_text === "string" && payload.output_text.length > 0) {
    return payload.output_text;
  }

  return null;
}

export class OpenAIProvider implements LlmProvider {
  readonly name = "openai";
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly organization: string | undefined;
  private readonly project: string | undefined;
  private readonly promptHardener: SystemPromptHardener;

  constructor(options: OpenAIProviderOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    this.baseUrl = sanitizeBaseUrl(
      options.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com",
      "https://api.openai.com"
    );
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl;
    this.organization = options.organization ?? process.env.OPENAI_ORG_ID;
    this.project = options.project ?? process.env.OPENAI_PROJECT_ID;
    this.promptHardener = new SystemPromptHardener();
  }

  async complete(input: CompletionInput): Promise<CompletionOutput> {
    if (!this.apiKey) {
      throw new ProviderConfigError("OPENAI_API_KEY is required for OpenAI provider");
    }
    const hardened = this.promptHardener.hardenCompletionInput(input);

    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${this.apiKey}`
    };
    if (this.organization) {
      headers["openai-organization"] = this.organization;
    }
    if (this.project) {
      headers["openai-project"] = this.project;
    }

    const { payload, requestId } = await postJson<OpenAIResponsePayload>({
      baseUrl: this.baseUrl,
      path: "/v1/responses",
      headers,
      body: {
        model: input.model,
        input: hardened.prompt,
        instructions: hardened.systemPrompt,
        ...(typeof input.maxTokens === "number" ? { max_output_tokens: input.maxTokens } : {}),
        ...(typeof input.temperature === "number" ? { temperature: input.temperature } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {})
      },
      ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
      timeoutMs: input.timeoutMs ?? this.timeoutMs
    });
    const usage = payloadUsage(payload);

    const text = extractOutputText(payload);
    if (!text) {
      throw new ProviderConfigError("OpenAI response did not include output_text");
    }

    return {
      text,
      model: payload.model ?? input.model,
      provider: this.name,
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

function payloadUsage(payload: OpenAIResponsePayload):
  | {
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
    }
  | undefined {
  const usage = {
    ...(typeof payload.usage?.input_tokens === "number"
      ? { inputTokens: payload.usage.input_tokens }
      : {}),
    ...(typeof payload.usage?.output_tokens === "number"
      ? { outputTokens: payload.usage.output_tokens }
      : {}),
    ...(typeof payload.usage?.total_tokens === "number" ? { totalTokens: payload.usage.total_tokens } : {})
  };

  return Object.keys(usage).length > 0 ? usage : undefined;
}
