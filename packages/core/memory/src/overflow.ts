import type { MemoryEntry } from "./types.js";

export interface SlidingWindowResult {
  kept: MemoryEntry[];
  removed: MemoryEntry[];
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function estimateEntrySize(entry: MemoryEntry): number {
  return normalizeWhitespace(entry.content).length + entry.role.length + 2;
}

function estimateTotalSize(entries: MemoryEntry[]): number {
  return entries.reduce((total, entry) => total + estimateEntrySize(entry), 0);
}

export function applySlidingWindow(
  entries: MemoryEntry[],
  maxEntries: number,
  maxChars: number
): SlidingWindowResult {
  const kept = [...entries];
  const removed: MemoryEntry[] = [];

  while (
    kept.length > 1 &&
    (kept.length > maxEntries || estimateTotalSize(kept) > maxChars)
  ) {
    const oldest = kept.shift();
    if (oldest) {
      removed.push(oldest);
    }
  }

  return {
    kept,
    removed
  };
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function summarizeEntries(entries: MemoryEntry[], maxChunkChars: number): string {
  if (entries.length === 0) {
    return "";
  }

  const lines = entries.map((entry) =>
    truncate(`${entry.role}: ${normalizeWhitespace(entry.content)}`, 140)
  );
  const chunk = `Summarized ${entries.length} earlier messages\n${lines.join("\n")}`;
  return truncate(chunk, maxChunkChars);
}

export function mergeSummaries(
  previousSummary: string | null,
  nextChunk: string,
  maxSummaryChars: number
): string {
  const next = previousSummary ? `${previousSummary}\n${nextChunk}` : nextChunk;
  if (next.length <= maxSummaryChars) {
    return next;
  }

  return next.slice(next.length - maxSummaryChars);
}
