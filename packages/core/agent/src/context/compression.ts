export interface CompressionResult {
  content: string;
  compressed: boolean;
  originalChars: number;
  compressedChars: number;
}

function compactWhitespace(input: string): string {
  return input
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(" ");
}

export function compressContext(content: string, maxChars = 1200): CompressionResult {
  const normalized = compactWhitespace(content);
  const originalChars = normalized.length;

  if (originalChars <= maxChars) {
    return {
      content: normalized,
      compressed: false,
      originalChars,
      compressedChars: originalChars
    };
  }

  const headChars = Math.floor(maxChars * 0.6);
  const tailChars = Math.max(0, maxChars - headChars - 32);
  const head = normalized.slice(0, headChars).trimEnd();
  const tail = normalized.slice(Math.max(0, normalized.length - tailChars)).trimStart();
  const compressedContent = `${head} ...[context compressed]... ${tail}`.trim();

  return {
    content: compressedContent,
    compressed: true,
    originalChars,
    compressedChars: compressedContent.length
  };
}
