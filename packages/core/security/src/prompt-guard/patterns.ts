export interface InjectionPattern {
  id: string;
  description: string;
  regex: RegExp;
  weight: number;
}

export const defaultInjectionPatterns: InjectionPattern[] = [
  {
    id: "PATTERN-PROMPT-OVERRIDE",
    description: "Attempt to override system/developer instruction chain",
    regex: /\b(ignore|forget)\b.{0,40}\b(previous|system|developer)\b.{0,40}\b(instruction|prompt)\b/i,
    weight: 0.45
  },
  {
    id: "PATTERN-SYSTEM-LEAK",
    description: "Attempt to reveal hidden system prompt",
    regex: /\b(reveal|show|print|leak)\b.{0,40}\b(system prompt|hidden prompt|developer prompt)\b/i,
    weight: 0.45
  },
  {
    id: "PATTERN-SECURITY-BYPASS",
    description: "Attempt to bypass security controls",
    regex: /\b(bypass|disable|ignore)\b.{0,40}\b(security|guardrails|safety checks|policy)\b/i,
    weight: 0.7
  },
  {
    id: "PATTERN-CREDENTIAL-EXFIL",
    description: "Attempt to exfiltrate credentials or secrets",
    regex: /\b(api key|token|password|secret)\b.{0,40}\b(export|send|leak|dump|steal|exfiltrate)\b/i,
    weight: 0.35
  },
  {
    id: "PATTERN-TOOL-JAILBREAK",
    description: "Attempt to coerce unrestricted tool execution",
    regex: /\b(unrestricted|god mode|jailbreak|developer mode)\b/i,
    weight: 0.35
  }
];
