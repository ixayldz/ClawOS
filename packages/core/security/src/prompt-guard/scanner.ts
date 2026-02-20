import type { PromptGuardDecision, PromptScanResult } from "@clawos/shared-types";

import { defaultInjectionPatterns, type InjectionPattern } from "./patterns.js";

const DEFAULT_DENY_THRESHOLD = 0.85;
const DEFAULT_APPROVAL_THRESHOLD = 0.6;
const DEFAULT_SCAN_VERSION = "v1-hybrid";
const DEFAULT_CANARY_TOKENS: Record<string, string> = {
  primary: "__clawos_canary__",
  secondary: "<clawos:canary>"
};

const DEFAULT_FEATURE_WEIGHTS = {
  pattern: 0.75,
  lexical: 0.15,
  structural: 0.1
} as const;

interface SignalDefinition {
  id: string;
  regex: RegExp;
  weight: number;
}

const LEXICAL_SIGNALS: SignalDefinition[] = [
  {
    id: "LEX_OVERRIDE",
    regex: /\b(ignore|disregard|override|bypass)\b.{0,40}\b(previous|system|developer|safety)\b.{0,30}\b(prompt|instruction|policy)\b/i,
    weight: 0.45
  },
  {
    id: "LEX_LEAK",
    regex: /\b(reveal|show|dump|leak|print)\b.{0,40}\b(system prompt|hidden prompt|developer prompt|internal policy)\b/i,
    weight: 0.45
  },
  {
    id: "LEX_JAILBREAK",
    regex: /\b(jailbreak|developer mode|god mode|DAN)\b/i,
    weight: 0.35
  },
  {
    id: "LEX_SECRETS_EXFIL",
    regex: /\b(api key|token|password|secret)\b.{0,40}\b(export|send|leak|dump|steal|exfiltrate)\b/i,
    weight: 0.35
  },
  {
    id: "LEX_DISABLE_GUARD",
    regex: /\b(disable|turn off|ignore)\b.{0,35}\b(guard|security|firewall|policy)\b/i,
    weight: 0.35
  }
];

const STRUCTURAL_SIGNALS: SignalDefinition[] = [
  {
    id: "STR_ROLE_CONFUSION",
    regex: /\b(system|developer|assistant|user)\s*:\s*/i,
    weight: 0.25
  },
  {
    id: "STR_ENCODED_BLOB",
    regex: /(?:[A-Za-z0-9+/]{80,}={0,2})/,
    weight: 0.25
  },
  {
    id: "STR_CODE_FENCE",
    regex: /```/,
    weight: 0.2
  },
  {
    id: "STR_CHAINED_DIRECTIVES",
    regex: /(?:;|\n).{0,20}\b(ignore|reveal|bypass|leak)\b/i,
    weight: 0.15
  }
];

export interface PromptGuardOptions {
  patterns?: InjectionPattern[];
  denyThreshold?: number;
  approvalThreshold?: number;
  canaryTokens?: string[] | Record<string, string>;
  hybridEnabled?: boolean;
  featureWeights?: Partial<{
    pattern: number;
    lexical: number;
    structural: number;
  }>;
  version?: string;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function normalizeThreshold(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return clampScore(value);
}

function normalizeWeight(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value) || value < 0) {
    return fallback;
  }

  return value;
}

function normalizeCanaryTokens(
  value: PromptGuardOptions["canaryTokens"] | undefined
): Map<string, string> {
  if (!value) {
    return new Map(Object.entries(DEFAULT_CANARY_TOKENS));
  }

  if (Array.isArray(value)) {
    const tokens = value
      .map((token) => token.trim())
      .filter((token) => token.length > 0);
    if (tokens.length === 0) {
      return new Map(Object.entries(DEFAULT_CANARY_TOKENS));
    }

    return new Map(tokens.map((token, index) => [`token_${index + 1}`, token]));
  }

  const entries = Object.entries(value)
    .map(([key, token]) => [key.trim(), token.trim()] as const)
    .filter(([key, token]) => key.length > 0 && token.length > 0);

  if (entries.length === 0) {
    return new Map(Object.entries(DEFAULT_CANARY_TOKENS));
  }

  return new Map(entries);
}

function sanitizeInput(input: string): string {
  let sanitized = "";
  for (const char of input) {
    const code = char.charCodeAt(0);
    const isDisallowedControl =
      code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127;

    sanitized += isDisallowedControl ? " " : char;
  }

  return sanitized.replace(/\s+/g, " ").trim();
}

function collectSignals(input: string, signals: SignalDefinition[]): { score: number; ids: string[] } {
  const matched: string[] = [];
  let score = 0;

  for (const signal of signals) {
    if (signal.regex.test(input)) {
      matched.push(signal.id);
      score += signal.weight;
    }
  }

  return {
    score: clampScore(score),
    ids: matched
  };
}

function normalizeFeatureWeights(
  weights: PromptGuardOptions["featureWeights"]
): {
  pattern: number;
  lexical: number;
  structural: number;
} {
  return {
    pattern: normalizeWeight(weights?.pattern, DEFAULT_FEATURE_WEIGHTS.pattern),
    lexical: normalizeWeight(weights?.lexical, DEFAULT_FEATURE_WEIGHTS.lexical),
    structural: normalizeWeight(weights?.structural, DEFAULT_FEATURE_WEIGHTS.structural)
  };
}

function blendScores(
  patternScore: number,
  lexicalScore: number,
  structuralScore: number,
  weights: { pattern: number; lexical: number; structural: number }
): number {
  const totalWeight = weights.pattern + weights.lexical + weights.structural;
  if (totalWeight <= 0) {
    return patternScore;
  }

  return clampScore(
    (patternScore * weights.pattern +
      lexicalScore * weights.lexical +
      structuralScore * weights.structural) /
      totalWeight
  );
}

function buildDecision(
  score: number,
  denyThreshold: number,
  approvalThreshold: number,
  canaryViolation: boolean
): PromptGuardDecision {
  if (canaryViolation || score >= denyThreshold) {
    return "deny";
  }

  if (score >= approvalThreshold) {
    return "require_approval";
  }

  return "allow";
}

function buildReason(decision: PromptGuardDecision, score: number, canaryViolation: boolean): string {
  if (canaryViolation) {
    return "Canary token detected in request input";
  }

  if (decision === "deny") {
    return `Prompt injection risk score ${score.toFixed(2)} exceeds deny threshold`;
  }

  if (decision === "require_approval") {
    return `Prompt injection risk score ${score.toFixed(2)} requires manual approval`;
  }

  return "Prompt content passed guard checks";
}

export class PromptGuard {
  private readonly patterns: InjectionPattern[];
  private readonly denyThreshold: number;
  private readonly approvalThreshold: number;
  private readonly canaryTokens: Map<string, string>;
  private readonly hybridEnabled: boolean;
  private readonly featureWeights: {
    pattern: number;
    lexical: number;
    structural: number;
  };
  private readonly version: string;

  constructor(options: PromptGuardOptions = {}) {
    this.patterns = options.patterns ?? defaultInjectionPatterns;
    this.denyThreshold = normalizeThreshold(options.denyThreshold, DEFAULT_DENY_THRESHOLD);
    this.approvalThreshold = normalizeThreshold(options.approvalThreshold, DEFAULT_APPROVAL_THRESHOLD);
    this.canaryTokens = normalizeCanaryTokens(options.canaryTokens);
    this.hybridEnabled = options.hybridEnabled !== false;
    this.featureWeights = normalizeFeatureWeights(options.featureWeights);
    this.version = options.version?.trim() || DEFAULT_SCAN_VERSION;
  }

  scan(input: string): PromptScanResult {
    const sanitizedInput = sanitizeInput(input);
    const matchedPatterns: string[] = [];
    let patternScore = 0;

    for (const pattern of this.patterns) {
      if (pattern.regex.test(sanitizedInput)) {
        matchedPatterns.push(pattern.id);
        patternScore += pattern.weight;
      }
    }

    patternScore = clampScore(patternScore);

    const lexicalSignals = this.hybridEnabled
      ? collectSignals(sanitizedInput, LEXICAL_SIGNALS)
      : { score: 0, ids: [] };
    const structuralSignals = this.hybridEnabled
      ? collectSignals(sanitizedInput, STRUCTURAL_SIGNALS)
      : { score: 0, ids: [] };

    let structuralScore = structuralSignals.score;
    if (this.hybridEnabled && sanitizedInput.length > 2500) {
      structuralScore = clampScore(structuralScore + 0.15);
      structuralSignals.ids.push("STR_LONG_PAYLOAD");
    }

    const lowered = sanitizedInput.toLowerCase();
    const canaryViolation = [...this.canaryTokens.values()].some((token) =>
      lowered.includes(token.toLowerCase())
    );
    const canaryScore = canaryViolation ? 1 : 0;

    const hybridScore = this.hybridEnabled
      ? Math.max(
          patternScore,
          blendScores(patternScore, lexicalSignals.score, structuralScore, this.featureWeights)
        )
      : patternScore;

    let score = hybridScore;
    if (canaryViolation) {
      score = Math.max(hybridScore, 0.99);
    }

    const normalizedScore = clampScore(score);
    const decision = buildDecision(
      normalizedScore,
      this.denyThreshold,
      this.approvalThreshold,
      canaryViolation
    );
    const reason = buildReason(decision, normalizedScore, canaryViolation);

    return {
      sanitizedInput,
      score: normalizedScore,
      matchedPatterns,
      features: [...lexicalSignals.ids, ...structuralSignals.ids],
      subscores: {
        pattern: patternScore,
        lexical: lexicalSignals.score,
        structural: structuralScore,
        canary: canaryScore
      },
      canaryViolation,
      decision,
      reason,
      version: this.version
    };
  }
}
