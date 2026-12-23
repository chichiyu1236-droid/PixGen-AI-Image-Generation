import { afterEach, describe, expect, it, vi } from "vitest";
import { metadata as layoutMetadata } from "@/app/layout";
import { metadata as loginMetadata } from "@/app/login/page";
import { metadata as homeMetadata } from "@/app/page";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { metadata as termsMetadata } from "@/app/terms/page";
import { metadata as upgradeMetadata } from "@/app/upgrade/page";

vi.mock("next/font/google", () => ({
  Noto_Sans_SC: () => ({ variable: "--font-body" }),
  Noto_Serif_SC: () => ({ variable: "--font-display" }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("robots.txt", () => {
  it("publishes the public allowlist, disallows private routes, and links to the configured sitemap", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://pixgen.example/");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "production.vercel.app");
    vi.stubEnv("VERCEL_URL", "preview.vercel.app");

    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: ["/", "/upgrade", "/terms", "/privacy"],
        disallow: ["/api/", "/admin/", "/auth/", "/pay/", "/generate", "/history", "/billing", "/login"],
      },
      sitemap: "https://pixgen.example/sitemap.xml",
    });
  });

  it.each([
    [undefined, "production.vercel.app", "preview.vercel.app", "https://production.vercel.app"],
    ["not a URL", "production.vercel.app", "preview.vercel.app", "https://production.vercel.app"],
    ["ftp://pixgen.example", "https://bad.example", "preview.vercel.app", "https://preview.vercel.app"],
    ["https://pix\tgen.example", "production.vercel.app", undefined, "https://production.vercel.app"],
    ["https://pix\rgen.example", undefined, "preview.vercel.app", "https://preview.vercel.app"],
    ["https://pix\ngen.example", undefined, undefined, "http://localhost:3000"],
    [undefined, undefined, undefined, "http://localhost:3000"],
    ["https://", "bad host", "bad/host", "http://localhost:3000"],
  ])("resolves the sitemap from %s, %s, and %s", (siteUrl, productionHost, previewHost, origin) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", siteUrl);
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", productionHost);
    vi.stubEnv("VERCEL_URL", previewHost);

    expect(robots().sitemap).toBe(`${origin}/sitemap.xml`);
  });
});

describe("sitemap.xml", () => {
  it("contains exactly the four public URLs and their crawl metadata", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://pixgen.example/");
    const lastModified = new Date("2026-12-21T00:00:00.000Z");

    expect(sitemap()).toEqual([
      { url: "https://pixgen.example/", lastModified, changeFrequency: "weekly", priority: 1 },
      { url: "https://pixgen.example/upgrade", lastModified, changeFrequency: "weekly", priority: 0.8 },
      { url: "https://pixgen.example/terms", lastModified, changeFrequency: "monthly", priority: 0.3 },
      { url: "https://pixgen.example/privacy", lastModified, changeFrequency: "monthly", priority: 0.3 },
    ]);
  });
});

describe("page metadata", () => {
  const sharedOpenGraph = { type: "website", locale: "zh_CN", siteName: "PixGen" };

  it("keeps the layout Open Graph defaults limited to shared site fields", () => {
    expect(layoutMetadata.openGraph).toEqual(sharedOpenGraph);
  });

  it.each([
    ["/", homeMetadata],
    ["/upgrade", upgradeMetadata],
    ["/terms", termsMetadata],
    ["/privacy", privacyMetadata],
  ])("uses the canonical path for the %s Open Graph URL", (path, metadata) => {
    expect(metadata.alternates?.canonical).toBe(path);
    expect(metadata.openGraph).toEqual({ ...sharedOpenGraph, url: path });
  });

  it("provides the upgrade page title, description, and canonical URL", () => {
    expect(upgradeMetadata).toMatchObject({
      title: "会员与积分方案 · PixGen",
      description: "查看 PixGen 免费试用、标准会员与 Pro 会员月付/年付方案、双积分池扣减规则与常见问题。",
      alternates: { canonical: "/upgrade" },
    });
  });

  it("sets the login title and tells crawlers to skip indexing and following links", () => {
    expect(loginMetadata).toMatchObject({
      title: "登录 · PixGen",
      robots: { index: false, follow: false },
    });
  });
});
