import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";
import { WEEKDAYS, type DayHours } from "@/lib/partners/settings";
import SettingsForms from "@/components/partners/SettingsForms";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/partner/settings">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.settings" });
  return { title: t("title"), robots: { index: false } };
}

export default async function SettingsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/partner/settings">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.settings" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Settings locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Settings({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).id;
  const partnerId = typeof raw === "string" ? raw : "";
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/partner/settings?id=${partnerId}` } },
      locale,
    });
  }
  // Only members of this partner may open its settings (RLS hides the rows too).
  const membership = UUID.test(partnerId)
    ? result.access.partners.find((p) => p.partnerId === partnerId)
    : undefined;
  if (!membership) notFound();
  const canEdit = membership.role === "owner" || membership.role === "manager";

  const t = await getTranslations({ locale, namespace: "Partners.settings" });
  const supabase = await createClient();
  const [partner, location, area, hours] = await Promise.all([
    supabase
      .from("partners")
      .select("display_name, email, phone, website, description, offers_dropoff, offers_pickup, offers_home_visit")
      .eq("id", partnerId)
      .maybeSingle(),
    supabase
      .from("partner_locations")
      .select("street, postcode, city")
      .eq("partner_id", partnerId)
      .order("created_at")
      .limit(1),
    supabase.from("service_areas").select("radius_km").eq("partner_id", partnerId).order("created_at").limit(1),
    supabase.from("partner_opening_hours").select("weekday, closed, opens_at, closes_at").eq("partner_id", partnerId),
  ]);

  const header = (
    <header className="flex flex-col gap-2">
      <p>
        <Link href="/partner" className="text-sm font-semibold text-primary underline">
          {t("back")}
        </Link>
      </p>
      <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
      <p className="text-muted">{membership.displayName}</p>
    </header>
  );

  if (partner.error || location.error || area.error || hours.error || !partner.data) {
    console.error("partner settings load failed", partner.error?.code ?? location.error?.code ?? area.error?.code ?? hours.error?.code);
    return (
      <>
        {header}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">
          {t("loadError")}
        </p>
      </>
    );
  }

  const p = partner.data;
  const loc = location.data[0];
  const savedHours = new Map(
    (hours.data ?? []).map((h) => [h.weekday as number, h] as const),
  );
  // Days not saved yet: weekdays 09:00 to 17:00, weekend closed, as a starting point.
  const days: DayHours[] = WEEKDAYS.map((d) => {
    const h = savedHours.get(d);
    if (h) return { weekday: d, closed: h.closed, opensAt: h.opens_at?.slice(0, 5) ?? null, closesAt: h.closes_at?.slice(0, 5) ?? null };
    return d <= 5
      ? { weekday: d, closed: false, opensAt: "09:00", closesAt: "17:00" }
      : { weekday: d, closed: true, opensAt: null, closesAt: null };
  });

  return (
    <>
      {header}
      {!canEdit ? <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4">{t("readOnly")}</p> : null}
      <SettingsForms
        partnerId={partnerId}
        canEdit={canEdit}
        radii={SITE.partnerServiceRadiiKm}
        profile={{
          displayName: p.display_name ?? "",
          email: p.email ?? "",
          phone: p.phone ?? "",
          website: p.website ?? "",
          description: p.description ?? "",
          offersDropoff: !!p.offers_dropoff,
          offersPickup: !!p.offers_pickup,
          offersHomeVisit: !!p.offers_home_visit,
        }}
        address={{
          street: loc?.street ?? "",
          postcode: loc?.postcode ?? "",
          city: loc?.city ?? "",
          radiusKm: area.data[0] ? Number(area.data[0].radius_km) : null,
        }}
        hours={days}
        hoursSaved={savedHours.size > 0}
      />
    </>
  );
}
