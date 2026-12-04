import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";
import { saveServiceArea } from "@/lib/admin/service-areas-actions";
import { FormMessage } from "@/components/auth/FormParts";

const SELECT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";
const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
const PAGE = 1000;

type Area = {
  id: string; name: string | null; radius_km: number; active: boolean;
  partner: { id: string; display_name: string; status: string } | null;
  city: string | null;
};

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/service-areas">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminServiceAreas" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminServiceAreasPage({ params, searchParams }: PageProps<"/[locale]/admin/service-areas">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminServiceAreas" });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminServiceAreas locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Reads every service area in pages (the API returns at most 1,000 rows per request) in a fixed order. */
async function loadAreas() {
  const supabase = await createClient();
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("service_areas")
      .select("id, name, radius_km, active, partner_id, partner:partners(id, display_name, status, locations:partner_locations(city))")
      .order("partner_id")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) {
      console.error("admin service areas load failed", error.code);
      return null;
    }
    rows.push(...(data as Record<string, unknown>[]));
    if (data.length < PAGE) break;
  }
  const one = <T,>(v: unknown) => (Array.isArray(v) ? (v[0] as T | undefined) ?? null : (v as T | null));
  return rows
    .map((r): Area => {
      const p = one<Record<string, unknown>>(r.partner);
      const loc = p ? one<{ city: string | null }>(p.locations) : null;
      return {
        id: String(r.id),
        name: (r.name as string | null) ?? null,
        radius_km: Number(r.radius_km),
        active: Boolean(r.active),
        partner: p ? { id: String(p.id), display_name: String(p.display_name ?? ""), status: String(p.status ?? "") } : null,
        city: loc?.city ?? null,
      };
    })
    .sort((a, b) => (a.partner?.display_name ?? "").localeCompare(b.partner?.display_name ?? ""));
}

async function AdminServiceAreas({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. RLS lets only admins (and the shop's owners and managers) change areas.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminServiceAreas" });
  const sp = await searchParams;
  const areas = await loadAreas();
  const notice = sp.done === "saved";
  const problem = Boolean(sp.error) || areas === null;
  const radii = SITE.partnerServiceRadiiKm;
  const status = (s: string) => (STATUSES as readonly string[]).includes(s) ? t(`status.${s as (typeof STATUSES)[number]}`) : s;

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {notice ? <FormMessage tone="success">{t("saved")}</FormMessage> : null}
      {problem ? <FormMessage tone="error">{t("error")}</FormMessage> : null}

      {areas?.length ? (
        <ul className="flex flex-col gap-2" aria-label={t("title")}>
          {areas.map((a) => {
            const shop = a.partner?.display_name ?? t("unknownShop");
            const p = `area-${a.id}`;
            return (
              <li key={a.id} className="flex min-w-0 flex-col gap-3 rounded-card border border-border p-4">
                <div className="flex flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2">
                    {a.partner ? (
                      <Link href={{ pathname: "/admin/partners", query: { status: a.partner.status } }} className="break-words font-semibold text-primary underline">
                        {shop}
                      </Link>
                    ) : <span className="font-semibold">{shop}</span>}
                    {a.partner ? <span className="rounded-full border border-border px-2 text-sm">{status(a.partner.status)}</span> : null}
                    {a.active ? null : <span className="rounded-full border border-border px-2 text-sm">{t("offBadge")}</span>}
                  </p>
                  <p className="break-words text-sm text-muted">
                    {t("line", { km: a.radius_km, city: a.city ?? t("noCity"), name: a.name ?? "" })}
                  </p>
                </div>
                <form action={saveServiceArea} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="id" value={a.id} />
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${p}-radius`} className="text-sm font-semibold">{t("radiusLabel")}</label>
                    <select id={`${p}-radius`} name="radiusKm" defaultValue={String(a.radius_km)} className={SELECT}>
                      {(radii as readonly number[]).includes(a.radius_km) ? null : <option value={String(a.radius_km)}>{t("radiusOption", { km: a.radius_km })}</option>}
                      {radii.map((r) => <option key={r} value={String(r)}>{t("radiusOption", { km: r })}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${p}-active`} className="text-sm font-semibold">{t("activeLabel")}</label>
                    <select id={`${p}-active`} name="active" defaultValue={a.active ? "1" : "0"} className={SELECT}>
                      <option value="1">{t("on")}</option>
                      <option value="0">{t("off")}</option>
                    </select>
                  </div>
                  <button type="submit" className={BUTTON} aria-label={t("saveFor", { name: shop })}>{t("save")}</button>
                </form>
              </li>
            );
          })}
        </ul>
      ) : areas ? (
        <p className="rounded-card border border-border p-4 text-muted">{t("empty")}</p>
      ) : null}
      <p className="text-sm text-muted">{t("note", { list: radii.join(", ") })}</p>
    </>
  );
}
