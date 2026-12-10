import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { searchPartners } from "@/lib/catalogue";
import { SITE } from "@/lib/site";
import ShopMap from "@/components/search/ShopMap";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/map">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminMap" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminMapPage({ params }: PageProps<"/[locale]/admin/map">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminMap">
      <MapBody locale={locale} />
    </AdminShell>
  );
}

const OPEN = ["requested", "accepted", "technician_on_the_way", "device_received", "in_repair", "repair_completed", "ready_for_collection", "out_for_delivery"];

async function MapBody({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "AdminMap" });
  const shops = (await searchPartners(SITE.launchCity.lat, SITE.launchCity.lng, 300)) ?? [];
  const supabase = await createClient();
  const { data } = await supabase.from("repair_jobs").select("partner_id").in("status", OPEN).limit(5000);
  const open = new Map<string, number>();
  for (const r of data ?? []) open.set(r.partner_id as string, (open.get(r.partner_id as string) ?? 0) + 1);
  return (
    <>
      <ShopMap
        origin={SITE.launchCity}
        label={t("mapLabel")}
        originLabel={t("centre")}
        googleLabel={t("google")}
        shops={shops.flatMap((p) => p.lat !== null && p.lng !== null
          ? [{ id: p.id, name: `${p.name} (${t("openJobs", { count: open.get(p.id) ?? 0 })})`, lat: p.lat, lng: p.lng, href: `/${locale}/repair-shop?id=${p.id}`, googleHref: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` }]
          : [])}
      />
      <ul className="flex flex-col gap-2">
        {shops.map((p) => (
          <li key={p.id} className="flex flex-wrap justify-between gap-2 rounded-card border border-border p-3">
            <span className="font-semibold">{p.name}</span>
            <span className="text-muted">{[p.city, t("openJobs", { count: open.get(p.id) ?? 0 })].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">{t("noGps")}</p>
    </>
  );
}
