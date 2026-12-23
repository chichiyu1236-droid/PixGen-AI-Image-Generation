import type { MetadataRoute } from "next";
import { getSiteOrigin } from "@/lib/seo/site-origin";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteOrigin = getSiteOrigin();
  const lastModified = new Date("2026-12-21T00:00:00.000Z");

  return [
    { url: `${siteOrigin}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${siteOrigin}/upgrade`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteOrigin}/terms`, lastModified, changeFrequency: "monthly", priority: 0.3 },
    { url: `${siteOrigin}/privacy`, lastModified, changeFrequency: "monthly", priority: 0.3 },
  ];
}
