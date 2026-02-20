import type { CompletionInput, CompletionOutput, LlmProvider } from "./base.js";
import { postJson, ProviderConfigError, sanitizeBaseUrl } from "./http.js";
import { SystemPromptHardener } from "../security/system-prompt-hardener.js";

export interface GoogleProviderOptions {
    apiKey?: string;
    baseUrl?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
}

interface GeminiPart {
    text?: string;
}

interface GeminiContent {
    parts?: GeminiPart[];
    role?: string;
}

interface GeminiCandidate {
    content?: GeminiContent;
    finishReason?: string;
}

interface GeminiResponsePayload {
    candidates?: GeminiCandidate[];
    modelVersion?: string;
    usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
    };
}

function extractText(payload: GeminiResponsePayload): string | null {
    const parts = payload.candidates?.[0]?.content?.parts;
    if (!parts || parts.length === 0) {
        return null;
    }

    const text = parts
        .filter((part) => typeof part.text === "string")
        .map((part) => part.text ?? "")
        .join("")
        .trim();

    return text.length > 0 ? text : null;
}

function normalizeModel(model: string): string {
    return model.startsWith("google/") ? model.slice("google/".length) : model;
}

export class GoogleProvider implements LlmProvider {
    readonly name = "google";
    private readonly apiKey: string | undefined;
    private readonly baseUrl: string;
    private readonly timeoutMs: number;
    private readonly fetchImpl: typeof fetch | undefined;
    private readonly promptHardener: SystemPromptHardener;

    constructor(options: GoogleProviderOptions = {}) {
        this.apiKey = options.apiKey ?? process.env.GOOGLE_API_KEY;
        this.baseUrl = sanitizeBaseUrl(
            options.baseUrl ?? process.env.GOOGLE_BASE_URL ?? "https://generativelanguage.googleapis.com",
            "https://generativelanguage.googleapis.com"
        );
        this.timeoutMs = options.timeoutMs ?? 30_000;
        this.fetchImpl = options.fetchImpl;
        this.promptHardener = new SystemPromptHardener();
    }

    async complete(input: CompletionInput): Promise<CompletionOutput> {
        if (!this.apiKey) {
            throw new ProviderConfigError("GOOGLE_API_KEY is required for Google provider");
        }
        const hardened = this.promptHardener.hardenCompletionInput(input);
        const model = normalizeModel(input.model);

        const { payload, requestId } = await postJson<GeminiResponsePayload>({
            baseUrl: this.baseUrl,
            path: `/v1/models/${model}:generateContent?key=${this.apiKey}`,
            headers: {
                "content-type": "application/json"
            },
            body: {
                contents: [
                    {
                        role: "user",
                        parts: [{ text: hardened.prompt }]
                    }
                ],
                ...(hardened.systemPrompt
                    ? {
                        systemInstruction: {
                            parts: [{ text: hardened.systemPrompt }]
                        }
                    }
                    : {}),
                generationConfig: {
                    ...(typeof input.maxTokens === "number" ? { maxOutputTokens: input.maxTokens } : {}),
                    ...(typeof input.temperature === "number" ? { temperature: input.temperature } : {})
                }
            },
            ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
            timeoutMs: input.timeoutMs ?? this.timeoutMs
        });

        const text = extractText(payload);
        if (!text) {
            throw new ProviderConfigError("Google Gemini response did not include text content");
        }

        const usage = buildUsage(payload.usageMetadata);

        return {
            text,
            model: payload.modelVersion ?? model,
            provider: this.name,
            ...(payload.candidates?.[0]?.finishReason
                ? { finishReason: payload.candidates[0].finishReason }
                : {}),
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

function buildUsage(usage: GeminiResponsePayload["usageMetadata"]):
    | {
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
    }
    | undefined {
    if (!usage) {
        return undefined;
    }

    const normalized = {
        ...(typeof usage.promptTokenCount === "number" ? { inputTokens: usage.promptTokenCount } : {}),
        ...(typeof usage.candidatesTokenCount === "number"
            ? { outputTokens: usage.candidatesTokenCount }
            : {}),
        ...(typeof usage.totalTokenCount === "number" ? { totalTokens: usage.totalTokenCount } : {})
    };

    return Object.keys(normalized).length > 0 ? normalized : undefined;
}
