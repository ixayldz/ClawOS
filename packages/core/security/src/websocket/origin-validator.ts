function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin.toLowerCase();
  } catch {
    return null;
  }
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export class WsOriginValidator {
  private readonly allowedOrigins: Set<string>;

  constructor(allowedOrigins: string[]) {
    this.allowedOrigins = new Set(
      allowedOrigins.map((origin) => normalizeOrigin(origin)).filter((origin): origin is string => !!origin)
    );
  }

  isAllowed(rawOrigin: string | string[] | undefined): boolean {
    const origin = firstHeaderValue(rawOrigin);
    if (!origin) {
      return false;
    }

    const normalized = normalizeOrigin(origin);
    if (!normalized) {
      return false;
    }

    return this.allowedOrigins.has(normalized);
  }
}
