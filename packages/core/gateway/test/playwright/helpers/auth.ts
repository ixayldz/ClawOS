import { createHmac } from "node:crypto";

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

export function createJwt(
  secret: string,
  options: {
    sub?: string;
    role?: "owner" | "admin" | "operator" | "viewer";
    workspaceId?: string;
    ttlSeconds?: number;
  } = {}
): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const sub = options.sub ?? "e2e-user";
  const payload = {
    sub,
    role: options.role ?? "operator",
    workspaceId: options.workspaceId ?? `default-${sub}`,
    iat: nowSeconds,
    exp: nowSeconds + (options.ttlSeconds ?? 60 * 60)
  };

  const header = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const data = `${header}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${signature}`;
}
