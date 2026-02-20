export interface CompletionInput {
  prompt: string;
  model: string;
  systemPrompt?: string;
  systemPromptMode?: "strict" | "compat";
  allowPromptOverride?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  metadata?: Record<string, unknown>;
}

export interface CompletionOutput {
  text: string;
  model: string;
  provider?: string;
  finishReason?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  raw?: unknown;
}

export interface LlmProvider {
  readonly name: string;
  complete(input: CompletionInput): Promise<CompletionOutput>;
}
