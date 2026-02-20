import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { getGatewayTokenFromCookies, getGatewayUrl } from "../../../../lib/gateway-auth";

export async function GET(request: NextRequest): Promise<Response> {
  const token = await getGatewayTokenFromCookies();
  if (!token) {
    return NextResponse.json(
      {
        error: "unauthorized",
        message: "Missing gateway token"
      },
      { status: 401 }
    );
  }

  const url = new URL(`${getGatewayUrl()}/api/v1/audit/export`);
  request.nextUrl.searchParams.forEach((value, key) => {
    url.searchParams.set(key, value);
  });

  const response = await fetch(url.toString(), {
    headers: {
      authorization: `Bearer ${token}`
    },
    cache: "no-store"
  });

  if (!response.ok) {
    return NextResponse.json(
      {
        error: "gateway_error",
        message: "Failed to export audit records"
      },
      { status: response.status }
    );
  }

  const body = await response.text();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "content-disposition": response.headers.get("content-disposition") ?? 'attachment; filename="audit.jsonl"'
    }
  });
}
