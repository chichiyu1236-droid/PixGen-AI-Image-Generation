import type { MetadataRoute } from "next";
import { getSiteOrigin } from "@/lib/seo/site-origin";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/upgrade", "/terms", "/privacy"],
      disallow: ["/api/", "/admin/", "/auth/", "/pay/", "/generate", "/history", "/billing", "/login"],
    },
    sitemap: `${getSiteOrigin()}/sitemap.xml`,
  };
}
