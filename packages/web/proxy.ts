import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

const PUBLIC_PATHS = ["/login", "/api/auth/login"];
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"]);

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function getClientIp(request: NextRequest): string | null {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }

  const realIp = request.headers.get("x-real-ip");
  return realIp?.trim() || null;
}

function isLoopbackIp(ip: string | null): boolean {
  if (!ip) {
    return false;
  }

  return LOOPBACK_HOSTS.has(ip);
}

export function proxy(request: NextRequest): NextResponse {
  const pathname = request.nextUrl.pathname;
  const hasSession = request.cookies.get("clawos_admin_session")?.value === "1";
  const enforceLoopbackOnly =
    process.env.NODE_ENV === "production" && process.env.ADMIN_LOOPBACK_ONLY !== "false";

  if (enforceLoopbackOnly && !isLoopbackIp(getClientIp(request))) {
    return new NextResponse("forbidden", { status: 403 });
  }

  if (!hasSession && !isPublicPath(pathname)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (hasSession && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp)$).*)"]
};
