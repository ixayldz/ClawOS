type FetchLike = typeof fetch;

export interface RequestResult<TPayload = unknown> {
  payload: TPayload;
  requestId?: string;
}

export interface JsonRequestOptions {
  baseUrl: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  fetchImpl?: FetchLike;
  timeoutMs: number;
}

function withTrailingSlashRemoved(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function parseJsonSafe(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function toMessage(errorBody: unknown, fallback: string): string {
  if (typeof errorBody === "string" && errorBody.trim().length > 0) {
    return errorBody;
  }

  if (!errorBody || typeof errorBody !== "object") {
    return fallback;
  }

  const errorRecord = errorBody as {
    error?: { message?: string } | string;
    message?: string;
  };

  if (typeof errorRecord.error === "string" && errorRecord.error.trim().length > 0) {
    return errorRecord.error;
  }

  if (
    errorRecord.error &&
    typeof errorRecord.error === "object" &&
    typeof errorRecord.error.message === "string" &&
    errorRecord.error.message.trim().length > 0
  ) {
    return errorRecord.error.message;
  }

  if (typeof errorRecord.message === "string" && errorRecord.message.trim().length > 0) {
    return errorRecord.message;
  }

  return fallback;
}

export class ProviderConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigError";
  }
}

export class ProviderRequestError extends Error {
  readonly statusCode: number | undefined;
  readonly requestId: string | undefined;
  readonly transient: boolean;

  constructor(
    message: string,
    options: {
      statusCode?: number;
      requestId?: string;
      transient?: boolean;
    } = {}
  ) {
    super(message);
    this.name = "ProviderRequestError";
    this.statusCode = options.statusCode;
    this.requestId = options.requestId;
    this.transient = options.transient ?? false;
  }
}

export function isRetryableProviderError(error: unknown): boolean {
  if (error instanceof ProviderRequestError) {
    return error.transient;
  }

  return false;
}

export function sanitizeBaseUrl(value: string, fallback: string): string {
  const raw = value.trim();
  if (raw.length === 0) {
    return fallback;
  }

  return withTrailingSlashRemoved(raw);
}

export async function postJson<TPayload = unknown>(
  options: JsonRequestOptions
): Promise<RequestResult<TPayload>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = withTrailingSlashRemoved(options.baseUrl);
  const url = `${baseUrl}${options.path}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: options.headers,
      body: JSON.stringify(options.body),
      signal: controller.signal
    });

    const requestId =
      response.headers.get("x-request-id") ??
      response.headers.get("request-id") ??
      undefined;

    const raw = await response.text();
    const parsed = parseJsonSafe(raw);

    if (!response.ok) {
      const message = toMessage(parsed, `Provider request failed with status ${response.status}`);
      throw new ProviderRequestError(message, {
        statusCode: response.status,
        ...(requestId ? { requestId } : {}),
        transient: response.status >= 500 || response.status === 429
      });
    }

    if (!parsed || typeof parsed !== "object") {
      throw new ProviderRequestError("Provider returned non-JSON response", {
        ...(requestId ? { requestId } : {}),
        transient: false
      });
    }

    return requestId
      ? {
          payload: parsed as TPayload,
          requestId
        }
      : {
          payload: parsed as TPayload
        };
  } catch (error) {
    if (error instanceof ProviderRequestError) {
      throw error;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "name" in error &&
      (error as { name?: string }).name === "AbortError"
    ) {
      throw new ProviderRequestError("Provider request timed out", {
        transient: true
      });
    }

    throw new ProviderRequestError(
      error instanceof Error ? error.message : "Provider request failed unexpectedly",
      {
        transient: true
      }
    );
  } finally {
    clearTimeout(timeout);
  }
}
