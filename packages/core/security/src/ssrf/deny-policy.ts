const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "169.254.169.254",
  "metadata.google.internal"
]);

function ipv4ToInt(ipv4: string): number | null {
  const parts = ipv4.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const numeric = parts.map((part) => Number.parseInt(part, 10));
  if (numeric.some((value) => Number.isNaN(value) || value < 0 || value > 255)) {
    return null;
  }

  return (
    ((numeric[0] ?? 0) << 24) |
    ((numeric[1] ?? 0) << 16) |
    ((numeric[2] ?? 0) << 8) |
    (numeric[3] ?? 0)
  ) >>> 0;
}

function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

function isPrivateIpv4(hostname: string): boolean {
  const numeric = ipv4ToInt(hostname);
  if (numeric === null) {
    return false;
  }

  const tenStart = ipv4ToInt("10.0.0.0") ?? 0;
  const tenEnd = ipv4ToInt("10.255.255.255") ?? 0;
  const cgnatStart = ipv4ToInt("100.64.0.0") ?? 0;
  const cgnatEnd = ipv4ToInt("100.127.255.255") ?? 0;
  const loopStart = ipv4ToInt("127.0.0.0") ?? 0;
  const loopEnd = ipv4ToInt("127.255.255.255") ?? 0;
  const linkLocalStart = ipv4ToInt("169.254.0.0") ?? 0;
  const linkLocalEnd = ipv4ToInt("169.254.255.255") ?? 0;
  const privateStart = ipv4ToInt("172.16.0.0") ?? 0;
  const privateEnd = ipv4ToInt("172.31.255.255") ?? 0;
  const lanStart = ipv4ToInt("192.168.0.0") ?? 0;
  const lanEnd = ipv4ToInt("192.168.255.255") ?? 0;

  return (
    inRange(numeric, tenStart, tenEnd) ||
    inRange(numeric, cgnatStart, cgnatEnd) ||
    inRange(numeric, loopStart, loopEnd) ||
    inRange(numeric, linkLocalStart, linkLocalEnd) ||
    inRange(numeric, privateStart, privateEnd) ||
    inRange(numeric, lanStart, lanEnd)
  );
}

function isBlockedHost(hostname: string): boolean {
  const lowered = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(lowered)) {
    return true;
  }

  if (isPrivateIpv4(lowered)) {
    return true;
  }

  return false;
}

export interface SsrfDecision {
  allowed: boolean;
  reason?: string;
}

export function evaluateSsrfTarget(urlValue: string): SsrfDecision {
  let parsed: URL;
  try {
    parsed = new URL(urlValue);
  } catch {
    return {
      allowed: false,
      reason: "Invalid URL format"
    };
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return {
      allowed: false,
      reason: "Only http/https URLs are allowed"
    };
  }

  if (isBlockedHost(parsed.hostname)) {
    return {
      allowed: false,
      reason: `Blocked SSRF target host '${parsed.hostname}'`
    };
  }

  return { allowed: true };
}
