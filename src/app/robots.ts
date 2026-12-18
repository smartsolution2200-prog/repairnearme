import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const base = siteBaseUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/*/admin", "/*/partner/", "/*/account", "/*/bookings", "/*/booking", "/*/cart", "/*/order", "/*/company", "/*/kiosk"],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
