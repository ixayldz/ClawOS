const SENSITIVE_FIELD_PATTERN =
  /(password|passwd|passphrase|secret|token|authorization|api[_-]?key|cookie|set-cookie|ssn|card|cvv|iban)/i;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const LONG_TOKEN_PATTERN = /\b[A-Za-z0-9_-]{32,}\b/g;
const CARD_PATTERN = /\b(?:\d[ -]*?){13,19}\b/g;

function redactString(value: string): string {
  return value
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(BEARER_PATTERN, "Bearer [REDACTED_TOKEN]")
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .replace(CARD_PATTERN, "[REDACTED_CARD]")
    .replace(LONG_TOKEN_PATTERN, "[REDACTED_TOKEN]");
}

function redactByFieldName(fieldName: string, value: unknown): unknown {
  if (!SENSITIVE_FIELD_PATTERN.test(fieldName)) {
    return undefined;
  }

  if (typeof value === "string") {
    return "[REDACTED]";
  }

  if (Array.isArray(value)) {
    return value.map(() => "[REDACTED]");
  }

  return "[REDACTED]";
}

function redactValue(value: unknown, visited: WeakSet<object>, fieldName?: string): unknown {
  if (fieldName) {
    const redacted = redactByFieldName(fieldName, value);
    if (redacted !== undefined) {
      return redacted;
    }
  }

  if (typeof value === "string") {
    return redactString(value);
  }

  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null ||
    value === undefined
  ) {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, visited));
  }

  if (typeof value === "object") {
    if (visited.has(value)) {
      return "[CIRCULAR]";
    }

    visited.add(value);
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      output[key] = redactValue(nested, visited, key);
    }
    return output;
  }

  return String(value);
}

export function redactAuditPayload(value: unknown): unknown {
  return redactValue(value, new WeakSet<object>());
}
