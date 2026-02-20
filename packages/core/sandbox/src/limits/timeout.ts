export const DEFAULT_TIMEOUT_MS = 5000;
export const MAX_TIMEOUT_MS = 120000;

export function normalizeTimeoutMs(value: number | undefined): number {
  if (!value || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_TIMEOUT_MS;
  }

  return Math.min(Math.floor(value), MAX_TIMEOUT_MS);
}

