import type { NextRequest } from "next/server";

/** The web app manifest of the kiosk app, so it can be installed on a phone or tablet. */
export function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("l") === "en" ? "en" : "da";
  return new Response(JSON.stringify({
    id: "/kiosk", name: "RepairNearMe Kiosk", short_name: "RNM Kiosk", lang: locale,
    start_url: `/${locale}/kiosk`, scope: `/${locale}/kiosk`, display: "standalone",
    background_color: "#ffffff", theme_color: "#2d2a2a",
    icons: [192, 512].flatMap((s) => ["any", "maskable"].map((purpose) => ({ src: `/api/kiosk/icon?size=${s}`, sizes: `${s}x${s}`, type: "image/png", purpose }))),
  }), { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}
