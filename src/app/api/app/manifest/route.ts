import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { isPartsShopPublished } from "@/lib/site-settings";

/** The web app manifest, so the site can be put on the home screen as an app. The kiosk has its own (api/kiosk/manifest). */
export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("l") === "en" ? "en" : "da";
  const [nav, meta, parts] = await Promise.all([
    getTranslations({ locale, namespace: "Nav" }),
    getTranslations({ locale, namespace: "Metadata" }),
    isPartsShopPublished().catch(() => false),
  ]);
  const icons = [192, 512].flatMap((s) => ["any", "maskable"].map((purpose) => ({ src: `/api/app/icon?size=${s}`, sizes: `${s}x${s}`, type: "image/png", purpose })));
  const shortcuts = [["post", "/tasks"], ["track", "/track"], ...(parts ? [["parts", "/parts"]] : [])]
    .map(([key, path]) => ({ name: nav(key as "post"), url: `/${locale}${path}`, icons: [icons[0]] }));
  return new Response(JSON.stringify({
    id: "/", name: "RepairNearMe", short_name: "RepairNearMe", description: meta("description"), lang: locale,
    start_url: `/${locale}`, scope: "/", display: "standalone",
    background_color: "#ffffff", theme_color: "#ffffff", icons, shortcuts,
  }), { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}
