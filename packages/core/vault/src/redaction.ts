const MASK = "***";

const SENSITIVE_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi,
  /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
  /\b(ghp_[A-Za-z0-9]{20,})\b/g
];

export function redactSensitiveText(text: string): string {
  return SENSITIVE_PATTERNS.reduce((acc, pattern) => acc.replace(pattern, MASK), text);
}

export function redactSensitiveValue<T>(value: T): T {
  if (typeof value === "string") {
    return redactSensitiveText(value) as T;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => redactSensitiveValue(entry)) as T;
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).map(([key, entry]) => {
      return [key, redactSensitiveValue(entry)];
    });

    return Object.fromEntries(entries) as T;
  }

  return value;
}
