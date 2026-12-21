import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, middleware } from "@/middleware";

const origin = "http://localhost:3000";
const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

describe("protected page middleware", () => {
  it.each([
    ["/generate?mode=agent", "%2Fgenerate%3Fmode%3Dagent"],
    ["/history", "%2Fhistory"],
    ["/billing", "%2Fbilling"],
    ["/pay/order?canceled=1", "%2Fpay%2Forder%3Fcanceled%3D1"],
  ])("redirects guests from %s", (path, encodedNext) => {
    expect(matches(path)).toBe(true);
    const response = middleware(new NextRequest(`${origin}${path}`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${origin}/login?next=${encodedNext}`);
  });

  it("passes cookie-bearing requests to the page for session validation", () => {
    const request = new NextRequest(`${origin}/generate?mode=agent`, {
      headers: { cookie: "sb-project-auth-token.0=unverified" },
    });
    const response = middleware(request);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("location")).toBeNull();
  });

  it("excludes Next data requests identified by the router", () => {
    expect(unstable_doesMiddlewareMatch({
      config,
      nextConfig: {},
      url: "/_next/data/build/generate.json",
      headers: { "x-nextjs-data": "1" },
    })).toBe(false);
  });

  it.each([
    "/", "/upgrade", "/login", "/auth/callback", "/terms", "/privacy",
    "/admin/orders", "/api/checkout", "/images/example.webp", "/_next/static/app.js", "/_next/image",
  ])("leaves %s outside the matcher", (path) => {
    expect(matches(path)).toBe(false);
  });
});
