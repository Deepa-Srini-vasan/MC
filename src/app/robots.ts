import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/core/site";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        // Product photos are served from /api/media, so that one API path stays crawlable.
        allow: ["/", "/api/media/"],
        disallow: [
          "/admin", "/api/", "/invoice/", "/checkout", "/cart/", "/account", "/login", "/order/", "/pay/", "/track",
          "/b2b", "/business/register", "/subscribe", "/unsubscribe/", "/*?preview=", "/r/", "/partner/",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
