import { createHmac, randomBytes } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(input: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

function base32Decode(input: string): Buffer {
  const normalized = input.replace(/[^A-Z2-7]/gi, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) {
      continue;
    }

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

function normalizeCode(code: string): string {
  return code.replace(/\s+/g, "").trim();
}

export interface TotpOptions {
  digits?: number;
  periodSeconds?: number;
  timestampMs?: number;
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(randomBytes(Math.max(10, byteLength)));
}

export function buildOtpAuthUri(input: {
  issuer: string;
  accountName: string;
  secret: string;
}): string {
  const issuer = input.issuer.trim();
  const accountName = input.accountName.trim();
  const label = `${issuer}:${accountName}`;

  const search = new URLSearchParams();
  search.set("secret", input.secret);
  search.set("issuer", issuer);
  search.set("algorithm", "SHA1");
  search.set("digits", "6");
  search.set("period", "30");

  return `otpauth://totp/${encodeURIComponent(label)}?${search.toString()}`;
}

export function maskTotpSecret(secret: string): string {
  if (secret.length <= 8) {
    return secret;
  }

  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

export function generateTotpCode(secret: string, options: TotpOptions = {}): string {
  const digits = Math.max(6, options.digits ?? 6);
  const periodSeconds = Math.max(15, options.periodSeconds ?? 30);
  const timestampMs = options.timestampMs ?? Date.now();

  const counter = Math.floor(timestampMs / 1000 / periodSeconds);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter), 0);

  const key = base32Decode(secret);
  const digest = createHmac("sha1", key).update(counterBuffer).digest();
  const lastByte = digest[digest.length - 1];
  if (lastByte === undefined) {
    throw new Error("Unable to generate TOTP code");
  }
  const offset = lastByte & 15;
  if (offset + 3 >= digest.length) {
    throw new Error("Unable to generate TOTP code");
  }
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;

  const otp = binary % 10 ** digits;
  return otp.toString().padStart(digits, "0");
}

export function validateTotpCode(
  secret: string,
  code: string,
  options: TotpOptions & { window?: number } = {}
): boolean {
  const normalizedCode = normalizeCode(code);
  if (!/^\d{6,10}$/.test(normalizedCode)) {
    return false;
  }

  const window = Math.max(0, options.window ?? 1);
  const timestampMs = options.timestampMs ?? Date.now();
  const periodMs = Math.max(15, options.periodSeconds ?? 30) * 1000;

  for (let delta = -window; delta <= window; delta += 1) {
    const candidateOptions: TotpOptions = {
      timestampMs: timestampMs + delta * periodMs
    };
    if (typeof options.digits === "number") {
      candidateOptions.digits = options.digits;
    }
    if (typeof options.periodSeconds === "number") {
      candidateOptions.periodSeconds = options.periodSeconds;
    }

    const expected = generateTotpCode(secret, candidateOptions);
    if (expected === normalizedCode) {
      return true;
    }
  }

  return false;
}
