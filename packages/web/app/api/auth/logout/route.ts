import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export async function POST(request: NextRequest): Promise<Response> {
  const response = NextResponse.redirect(new URL("/login", request.url));
  response.cookies.set({
    name: "clawos_admin_session",
    value: "",
    path: "/",
    expires: new Date(0)
  });
  response.cookies.set({
    name: "clawos_gateway_token",
    value: "",
    path: "/",
    expires: new Date(0)
  });
  return response;
}
