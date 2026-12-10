import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/reports">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminReports" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[locale]/admin/reports">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminReports">
      <Body locale={locale} />
    </AdminShell>
  );
}

type Job = { status: string; created_at: string; status_changed_at: string; approved_price_ore: number | null; quoted_price_ore: number | null; partner_id: string; shop: { display_name: string } | { display_name: string }[] | null };
type Entry = { completed_on: string; commission_ore: number | null; base_ore: number | null };

async function Body({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "AdminReports" });
  const supabase = await createClient();
  const since = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 5, 1)).toISOString();
  const jobs: Job[] = [];
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase.from("repair_jobs")
      .select("id, status, created_at, status_changed_at, approved_price_ore, quoted_price_ore, partner_id, shop:partners(display_name)")
      .gte("created_at", since).order("created_at").order("id").range(page * 1000, page * 1000 + 999);
    if (error || !data?.length) break;
    jobs.push(...(data as unknown as Job[]));
    if (data.length < 1000) break;
  }
  const { data: entryData } = await supabase.from("commission_entries").select("completed_on, commission_ore, base_ore").gte("completed_on", since.slice(0, 10)).limit(1000);
  const entries = (entryData ?? []) as Entry[];
  const month = (iso: string) => iso.slice(0, 7);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(since); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7);
  }).reverse();
  const rows = months.map((m) => {
    const created = jobs.filter((j) => month(j.created_at) === m);
    const done = jobs.filter((j) => j.status === "completed" && month(j.status_changed_at) === m);
    const ent = entries.filter((e) => month(e.completed_on) === m);
    return {
      m,
      requests: created.length,
      cancelled: created.filter((j) => j.status === "cancelled" || j.status === "rejected").length,
      completed: done.length,
      revenue: ent.reduce((s, e) => s + (e.base_ore ?? 0), 0),
      commission: ent.reduce((s, e) => s + (e.commission_ore ?? 0), 0),
    };
  });
  const shops = new Map<string, { name: string; requests: number; completed: number }>();
  for (const j of jobs) {
    const name = (Array.isArray(j.shop) ? j.shop[0] : j.shop)?.display_name ?? j.partner_id;
    const s = shops.get(j.partner_id) ?? { name, requests: 0, completed: 0 };
    s.requests++; if (j.status === "completed") s.completed++;
    shops.set(j.partner_id, s);
  }
  const cell = "border-b border-border p-2 text-right";
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="p-2 text-left font-semibold">{t("byMonth")}</caption>
          <thead><tr>
            <th scope="col" className="border-b border-border p-2 text-left">{t("month")}</th>
            {(["requests", "cancelled", "completed", "revenue", "commission"] as const).map((k) => <th key={k} scope="col" className={cell}>{t(k)}</th>)}
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.m}><th scope="row" className="border-b border-border p-2 text-left">{r.m}</th>
              <td className={cell}>{r.requests}</td><td className={cell}>{r.cancelled}</td><td className={cell}>{r.completed}</td>
              <td className={cell}>{formatKr(r.revenue, locale)}</td><td className={cell}>{formatKr(r.commission, locale)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="p-2 text-left font-semibold">{t("byShop")}</caption>
          <thead><tr>
            <th scope="col" className="border-b border-border p-2 text-left">{t("shop")}</th>
            <th scope="col" className={cell}>{t("requests")}</th><th scope="col" className={cell}>{t("completed")}</th>
          </tr></thead>
          <tbody>{[...shops.values()].sort((a, b) => b.requests - a.requests).map((s) => (
            <tr key={s.name}><th scope="row" className="border-b border-border p-2 text-left">{s.name}</th>
              <td className={cell}>{s.requests}</td><td className={cell}>{s.completed}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <p className="text-sm text-muted">{t("note")}</p>
    </>
  );
}
