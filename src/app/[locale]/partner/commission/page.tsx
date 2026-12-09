import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatCommission } from "@/lib/admin/commissions";
import { type CommissionEntry, monthOf, parseMonth, statementsByMonth } from "@/lib/commission-statement";
import { FormMessage } from "@/components/auth/FormParts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PAGE = 1000;

type Entry = CommissionEntry & {
  id: string; kind: "percent" | "fixed" | null; percent_bp: number | null; fixed_ore: number | null;
  repair_jobs: { id: string; reference: string; device_model: string | null } | null;
};
type Preview = { kind: "percent" | "fixed"; percent_bp: number | null; fixed_ore: number | null };

export async function generateMetadata({ params }: PageProps<"/[locale]/partner/commission">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "CommissionStatements" });
  return { title: t("shopTitle"), robots: { index: false } };
}

export default async function PartnerCommissionPage({ params, searchParams }: PageProps<"/[locale]/partner/commission">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "CommissionStatements" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <PartnerCommission locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PartnerCommission({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const partnerId = typeof sp.id === "string" ? sp.id : "";
  const result = await getUserAccess();
  if (!result) {
    return redirect({ href: { pathname: "/login", query: { next: `/${locale}/partner/commission?id=${partnerId}` } }, locale });
  }
  const membership = UUID.test(partnerId) ? result.access.partners.find((p) => p.partnerId === partnerId) : undefined;
  if (!membership) notFound();
  const t = await getTranslations({ locale, namespace: "CommissionStatements" });
  const back = (
    <p><Link href="/partner" className="text-sm font-semibold text-primary underline">{t("backToPartner")}</Link></p>
  );
  // Commission is for owners and managers; the database shows technicians nothing either.
  if (membership.role === "technician") {
    return (<>{back}<h1 className="text-3xl font-bold tracking-tight">{t("shopTitle")}</h1><p className="text-muted">{t("ownersOnly")}</p></>);
  }

  const supabase = await createClient();
  const [preview, loaded] = await Promise.all([
    supabase.rpc("commission_preview", { p_partner_id: partnerId, p_category_id: null, p_amount_ore: 100000 }),
    (async () => {
      const rows: Entry[] = [];
      for (let a = 0; ; a += PAGE) {
        const { data, error } = await supabase.from("commission_entries")
          .select("id, completed_on, base_ore, commission_ore, kind, percent_bp, fixed_ore, invoiced_at, paid_at, repair_jobs(id, reference, device_model)")
          .eq("partner_id", partnerId)
          .order("completed_on", { ascending: false }).order("id").range(a, a + PAGE - 1);
        if (error) {
          console.error("shop commission load failed", error.code);
          return null;
        }
        rows.push(...(data as unknown as Entry[]));
        if (data.length < PAGE) return rows;
      }
    })(),
  ]);
  const rule = ((preview.data as Preview[] | null) ?? [])[0];
  const entries = loaded ?? [];
  const statements = statementsByMonth(entries);
  const month = parseMonth(sp.m) ?? statements[0]?.month ?? null;
  const lines = month ? entries.filter((e) => monthOf(e.completed_on) === month) : [];
  const kr = (ore: number) => formatCommission("fixed", null, ore, locale);
  const monthLabel = (m: string) =>
    new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  const day = (d: string) =>
    new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

  return (
    <>
      {back}
      <h1 className="text-3xl font-bold tracking-tight">{t("shopTitle")}</h1>
      <p className="text-muted">{t("shopIntro", { shop: membership.displayName })}</p>
      <p className="rounded-card border border-border bg-card p-4">
        {rule ? t("currentRate", { rate: formatCommission(rule.kind, rule.percent_bp, rule.fixed_ore, locale) }) : t("noRate")}
      </p>
      <p className="text-sm text-muted">{t("howToPay")}</p>
      {loaded === null || preview.error ? <FormMessage tone="error">{t("error")}</FormMessage> : null}

      <section aria-labelledby="statements-heading" className="flex flex-col gap-3">
        <h2 id="statements-heading" className="text-xl font-semibold">{t("statementsHeading")}</h2>
        {statements.length ? (
          <ul className="flex flex-col gap-2">
            {statements.map((s) => (
              <li key={s.month} className={`flex min-w-0 flex-col gap-1 rounded-card border p-4 ${s.month === month ? "border-primary" : "border-border"}`}>
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={{ pathname: "/partner/commission", query: { id: partnerId, m: s.month } }}
                    className="font-semibold capitalize text-primary underline" aria-current={s.month === month ? "true" : undefined}>
                    {monthLabel(s.month)}
                  </Link>
                  <span className="rounded-full border border-border px-2 text-sm">{t(`states.${s.state}`)}</span>
                </p>
                <p>{t("shopLine", { jobs: s.jobs, value: kr(s.baseOre), commission: kr(s.commissionOre) })}</p>
                {s.missingPrice ? <p className="text-sm text-muted">{t("missingPrice", { count: s.missingPrice })}</p> : null}
              </li>
            ))}
          </ul>
        ) : loaded ? <p className="rounded-card border border-border p-4 text-muted">{t("shopEmpty")}</p> : null}
      </section>

      {month && lines.length ? (
        <section aria-labelledby="lines-heading" className="flex flex-col gap-3">
          <h2 id="lines-heading" className="text-lg font-semibold">{t("linesHeading", { month: monthLabel(month) })}</h2>
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
            {lines.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 p-3">
                <span className="min-w-0 break-words">
                  {day(e.completed_on)} ·{" "}
                  {e.repair_jobs ? (
                    <Link href={{ pathname: "/booking", query: { id: e.repair_jobs.id } }} className="font-semibold text-primary underline">
                      {e.repair_jobs.reference}
                    </Link>
                  ) : "—"}
                  {e.repair_jobs?.device_model ? ` · ${e.repair_jobs.device_model}` : ""}
                </span>
                <span>
                  {e.base_ore === null ? t("noPrice") : kr(e.base_ore)}
                  {" → "}
                  <strong>{e.commission_ore === null ? "—" : kr(e.commission_ore)}</strong>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
