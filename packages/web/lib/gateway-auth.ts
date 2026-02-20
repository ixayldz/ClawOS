import { createHmac } from "node:crypto";
import { cookies } from "next/headers";

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

export function getGatewayUrl(): string {
  return process.env.GATEWAY_URL ?? process.env.NEXT_PUBLIC_GATEWAY_URL ?? "http://localhost:18789";
}

export function getGatewayWsBaseUrl(): string {
  const url = new URL(getGatewayUrl());
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "";
  url.search = "";
  return url.toString().replace(/\/$/, "");
}

export function createDevGatewayJwtToken(role: "admin" | "owner" = "admin"): string {
  const secret = process.env.GATEWAY_JWT_SECRET ?? process.env.JWT_SECRET;
  const isProduction = process.env.NODE_ENV === "production";

  if (!secret || (isProduction && (secret === "change-me" || secret.length < 16))) {
    throw new Error("GATEWAY_JWT_SECRET (or JWT_SECRET) must be configured with a strong value");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const payload = {
    sub: "web-admin",
    role,
    workspaceId: "default-web-admin",
    iat: nowSeconds,
    exp: nowSeconds + 60 * 60 * 8
  };

  const encodedHeader = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const data = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${signature}`;
}

export async function getGatewayTokenFromCookies(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get("clawos_gateway_token")?.value ?? null;
}
