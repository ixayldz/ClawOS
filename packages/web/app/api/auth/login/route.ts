import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { createDevGatewayJwtToken } from "../../../../lib/gateway-auth";

export async function POST(request: NextRequest): Promise<Response> {
  const isProduction = process.env.NODE_ENV === "production";
  const formData = await request.formData();
  const passcode = formData.get("passcode");

  if (typeof passcode !== "string" || passcode.length === 0) {
    return NextResponse.redirect(new URL("/login?error=missing", request.url));
  }

  const expected =
    process.env.ADMIN_PASSCODE ?? process.env.ADMIN_DEV_TOKEN ?? (isProduction ? undefined : "clawos-admin");
  if (!expected) {
    return NextResponse.json(
      {
        error: "config_error",
        message: "ADMIN_PASSCODE is required in production"
      },
      {
        status: 503
      }
    );
  }
  if (passcode !== expected) {
    return NextResponse.redirect(new URL("/login?error=invalid", request.url));
  }

  let gatewayToken: string;
  try {
    gatewayToken = createDevGatewayJwtToken("admin");
  } catch (error) {
    return NextResponse.json(
      {
        error: "config_error",
        message: error instanceof Error ? error.message : "Gateway JWT secret is not configured"
      },
      {
        status: 503
      }
    );
  }

  const response = NextResponse.redirect(new URL("/", request.url));
  response.cookies.set({
    name: "clawos_admin_session",
    value: "1",
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  });
  response.cookies.set({
    name: "clawos_gateway_token",
    value: gatewayToken,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction
  });

  return response;
}
