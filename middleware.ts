import { NextResponse, type NextRequest } from "next/server";
import { buildLoginPath, hasSupabaseAuthCookie } from "@/lib/auth/redirect";

export function middleware(request: NextRequest) {
  // Cookie presence only skips the early redirect. The page validates the session.
  if (hasSupabaseAuthCookie(request.cookies.getAll())) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  return NextResponse.redirect(new URL(buildLoginPath(pathname, search), request.url), 307);
}

export const config = {
  // Next also matches Pages Router data URLs and marks them with x-nextjs-data.
  matcher: [
    { source: "/generate/:path*", missing: [{ type: "header", key: "x-nextjs-data" }] },
    { source: "/history/:path*", missing: [{ type: "header", key: "x-nextjs-data" }] },
    { source: "/billing/:path*", missing: [{ type: "header", key: "x-nextjs-data" }] },
    { source: "/pay/:path*", missing: [{ type: "header", key: "x-nextjs-data" }] },
  ],
};
