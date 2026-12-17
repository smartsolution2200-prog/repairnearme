import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatCommission } from "@/lib/admin/commissions";
import { markCommissionMonth } from "@/lib/admin/commissions-actions";
import { type CommissionEntry, currentMonth, monthRange, parseMonth, summarize } from "@/lib/commission-statement";
import { FormMessage } from "@/components/auth/FormParts";

const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-card";
const PAGE = 1000;

type Row = CommissionEntry & { partner_id: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/commissions/statements">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "CommissionStatements" });
  return { title: t("adminTitle"), robots: { index: false } };
}

export default async function AdminStatementsPage({ params, searchParams }: PageProps<"/[locale]/admin/commissions/statements">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "CommissionStatements" });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminStatements locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function AdminStatements({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. The database function checks for admin again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "CommissionStatements" });
  const sp = await searchParams;
  const month = parseMonth(sp.m) ?? currentMonth();
  const { from, to } = monthRange(month);
  const supabase = await createClient();

  const rows: Row[] = [];
  let failed = false;
  for (let a = 0; ; a += PAGE) {
    const { data, error } = await supabase.from("commission_entries")
      .select("partner_id, completed_on, base_ore, commission_ore, invoiced_at, paid_at")
      .gte("completed_on", from).lt("completed_on", to)
      .order("partner_id").order("completed_on").order("id").range(a, a + PAGE - 1);
    if (error) {
      console.error("admin commission statements load failed", error.code);
      failed = true;
      break;
    }
    rows.push(...(data as Row[]));
    if (data.length < PAGE) break;
  }
  const ids = [...new Set(rows.map((r) => r.partner_id))];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("partners").select("id, display_name").in("id", ids.slice(i, i + 200));
    for (const p of (data ?? []) as { id: string; display_name: string }[]) names.set(p.id, p.display_name);
  }
  const shops = ids
    .map((id) => ({ id, name: names.get(id) ?? t("unknownShop"), s: summarize(month, rows.filter((r) => r.partner_id === id)) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const total = summarize(month, rows);
  const kr = (ore: number) => formatCommission("fixed", null, ore, locale);
  const monthLabel = (m: string) =>
    new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  const notice = ["invoiced", "paid", "undone"].find((n) => n === sp.done);

  const markForm = (partnerId: string, name: string, step: "invoiced" | "paid", done: boolean, label: string) => (
    <form action={markCommissionMonth}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="partnerId" value={partnerId} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="done" value={done ? "1" : "0"} />
      <button type="submit" className={OUTLINE} aria-label={`${label}: ${name}`}>{label}</button>
    </form>
  );

  return (
    <>
      <p><Link href="/admin/commissions" className="text-sm font-semibold text-primary underline">{t("backToCommissions")}</Link></p>
      <h1 className="page-title">{t("adminTitle")}</h1>
      <p className="text-muted">{t("adminIntro")}</p>
      {notice ? <FormMessage tone="success">{t(`notices.${notice}`)}</FormMessage> : null}
      {sp.error || failed ? <FormMessage tone="error">{t("error")}</FormMessage> : null}

      <nav aria-label={t("monthNav")} className="flex flex-wrap items-center gap-3">
        <Link href={{ pathname: "/admin/commissions/statements", query: { m: shiftMonth(month, -1) } }} className={OUTLINE}>{t("previous")}</Link>
        <h2 className="text-xl font-semibold capitalize">{monthLabel(month)}</h2>
        <Link href={{ pathname: "/admin/commissions/statements", query: { m: shiftMonth(month, 1) } }} className={OUTLINE}>{t("next")}</Link>
        <a href={`/api/admin/commission-export?m=${month}`} className="font-semibold text-primary underline" download>{t("export")}</a>
      </nav>

      <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4">
        {t("totalLine", { jobs: total.jobs, value: kr(total.baseOre), commission: kr(total.commissionOre) })}
      </p>

      {shops.length ? (
        <ul className="flex flex-col gap-3">
          {shops.map(({ id, name, s }) => (
            <li key={id} className="flex min-w-0 flex-col gap-2 rounded-card border border-border p-4">
              <p className="flex flex-wrap items-center gap-2">
                <span className="break-words font-semibold">{name}</span>
                <span className="rounded-full border border-border px-2 text-sm">{t(`states.${s.state}`)}</span>
              </p>
              <p>{t("shopLine", { jobs: s.jobs, value: kr(s.baseOre), commission: kr(s.commissionOre) })}</p>
              {s.missingPrice ? <p className="text-sm text-muted">{t("missingPrice", { count: s.missingPrice })}</p> : null}
              <div className="flex flex-wrap gap-2">
                {s.state === "open" ? markForm(id, name, "invoiced", true, t("markInvoiced")) : null}
                {s.state !== "paid" ? markForm(id, name, "paid", true, t("markPaid")) : null}
                {s.state !== "open" ? markForm(id, name, "invoiced", false, t("undo")) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : failed ? null : <p className="rounded-card border border-border p-4 text-muted">{t("adminEmpty")}</p>}
    </>
  );
}
