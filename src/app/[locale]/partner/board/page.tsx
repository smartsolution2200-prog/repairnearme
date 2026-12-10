import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { changeJobStatus } from "@/lib/jobs/actions";
import { setJobPaid } from "@/lib/jobs/media-actions";
import { JOB_SELECT, toJob, type JobRow } from "@/lib/jobs/load";
import { latestQuote, partnerNext } from "@/lib/jobs/status";
import { formatKr } from "@/lib/partners/services";
import LiveRefresh from "@/components/live/LiveRefresh";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COLUMNS = ["new", "diagnosing", "approval", "repairing", "ready", "collected"] as const;
type Column = (typeof COLUMNS)[number];
type Card = JobRow & { paidAt: string | null; shop: string; order: { order_number: string; discount_code: string | null; discount_percent_bp: number | null } | null };
const OVERDUE_DAYS = 3;
const COLOR: Record<Column, string> = {
  new: "border-l-sky-500", diagnosing: "border-l-amber-500", approval: "border-l-orange-500",
  repairing: "border-l-indigo-500", ready: "border-l-emerald-500", collected: "border-l-violet-500",
};

const nowMs = () => Date.now();

function columnOf(j: JobRow): Column | null {
  const q = latestQuote(j.quotes)?.status;
  switch (j.status) {
    case "requested": return "new";
    case "accepted": case "technician_on_the_way": case "device_received": return q === "pending" ? "approval" : "diagnosing";
    case "in_repair": return "repairing";
    case "repair_completed": case "ready_for_collection": case "out_for_delivery": return "ready";
    case "completed": return Date.now() - Date.parse(j.statusChangedAt) < 3 * 86400000 ? "collected" : null;
    default: return null;
  }
}

export async function generateMetadata({ params }: PageProps<"/[locale]/partner/board">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Board" });
  return { title: t("title"), robots: { index: false } };
}

export default async function BoardPage({ params, searchParams }: PageProps<"/[locale]/partner/board">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="flex w-full flex-1 flex-col gap-4 px-4 py-6 sm:px-6">
      <Suspense fallback={null}>
        <Board locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Board({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const now = nowMs();
  const one = (v: unknown) => (typeof v === "string" ? v : "");
  const partnerId = one(sp.id);
  const result = await getUserAccess();
  if (!result) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/partner/board?id=${partnerId}` } }, locale });
  const membership = UUID.test(partnerId) ? result.access.partners.find((p) => p.partnerId === partnerId) : undefined;
  // Admin sees every shop's board read-only (RLS lets admins read all jobs).
  const adminView = !membership && !partnerId && result.access.platformRoles.includes("admin");
  if (!membership && !adminView) notFound();
  const canDecide = membership?.role !== "technician";
  const t = await getTranslations({ locale, namespace: "Board" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const q = one(sp.q).trim().toLowerCase().slice(0, 60);
  const svc = ["dropoff", "pickup", "home_visit"].find((s) => s === sp.svc) ?? "";

  const supabase = await createClient();
  let query = supabase.from("repair_jobs").select(`${JOB_SELECT}, paid_at, shop:partners(display_name), ord:repair_orders(order_number, discount_code, discount_percent_bp)`)
    .not("status", "in", "(rejected,cancelled)");
  if (!adminView) query = query.eq("partner_id", partnerId);
  const { data } = await query.order("created_at", { ascending: true }).limit(1000);
  const shopOf = (v: unknown) => ((Array.isArray(v) ? v[0] : v) as { display_name?: string } | null)?.display_name ?? "";
  let cards: Card[] = (data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    return { ...toJob(row, locale), paidAt: (row.paid_at as string | null) ?? null, shop: shopOf(row.shop), order: ((Array.isArray(row.ord) ? row.ord[0] : row.ord) as Card["order"]) ?? null };
  });
  if (svc) cards = cards.filter((c) => c.serviceType === svc);
  if (q) cards = cards.filter((c) => [c.reference, c.contactName, c.contactPhone, c.deviceModel ?? ""].some((v) => v.toLowerCase().includes(q)));
  const by = new Map<Column, Card[]>(COLUMNS.map((c) => [c, []]));
  for (const c of cards) {
    const col = columnOf(c);
    if (col) by.get(col)!.push(c);
  }
  const due = cards.filter((c) => columnOf(c) && !c.paidAt && c.status !== "requested").length;
  const today = cards.filter((c) => now - Date.parse(c.createdAt) < 86400000).length;
  const time = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  const age = (iso: string) => {
    const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
    return m < 60 ? t("ageMin", { n: m }) : m < 1440 ? t("ageHours", { n: Math.floor(m / 60) }) : t("ageDays", { n: Math.floor(m / 1440) });
  };
  const chip = "inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold";
  const filterHref = (s: string) => ({ pathname: "/partner/board" as const, query: { ...(partnerId ? { id: partnerId } : {}), ...(s ? { svc: s } : {}), ...(q ? { q } : {}) } });

  return (
    <>
      <LiveRefresh sources={[adminView ? { table: "repair_jobs" } : { table: "repair_jobs", filter: `partner_id=eq.${partnerId}` }, { table: "repair_job_quotes" }]} label={t("updated")} />
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-foreground px-4 py-3 text-background">
        <div>
          <h1 className="text-xl font-bold">{t("title")}</h1>
          <p className="text-sm opacity-80">{membership?.displayName ?? t("allShops")}</p>
        </div>
        <form method="get" className="flex min-w-0 flex-1 justify-center" role="search">
          {partnerId ? <input type="hidden" name="id" value={partnerId} /> : null}
          {svc ? <input type="hidden" name="svc" value={svc} /> : null}
          <label htmlFor="board-q" className="sr-only">{t("search")}</label>
          <input id="board-q" name="q" defaultValue={q} placeholder={t("search")} className="min-h-11 w-full max-w-md rounded-lg px-3 text-base text-foreground" />
        </form>
        <p className="flex items-center gap-2 text-sm"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400" />{t("live")}</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-2">
          {COLUMNS.map((c) => <li key={c} className={chip}><span className="text-lg">{by.get(c)!.length}</span>{t(`col.${c}`)}</li>)}
          <li className="inline-flex min-h-11 items-center rounded-full bg-orange-100 px-4 text-sm font-semibold text-orange-800">{t("paymentDue", { count: due })}</li>
        </ul>
        <nav aria-label={t("filter")} className="flex flex-wrap items-center gap-2">
          {["", "dropoff", "pickup", "home_visit"].map((s) => (
            <Link key={s || "all"} href={filterHref(s)} aria-current={s === svc ? "true" : undefined}
              className={`${chip} ${s === svc ? "!bg-foreground !text-background" : ""}`}>{s ? tj(`serviceTypes.${s}`) : t("all")}</Link>
          ))}
          <span className="text-sm text-muted">{t("today", { count: today })}</span>
        </nav>
      </div>

      <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-6">
        {COLUMNS.map((col) => (
          <section key={col} aria-labelledby={`col-${col}`} className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-card p-3">
            <h2 id={`col-${col}`} className="flex items-center gap-2 font-semibold">
              {t(`col.${col}`)} <span className="rounded-full bg-foreground px-2 text-sm text-background">{by.get(col)!.length}</span>
            </h2>
            <p className="-mt-2 text-xs text-muted">{t(`hint.${col}`)}</p>
            {by.get(col)!.length ? by.get(col)!.map((c) => {
              const next = adminView ? [] : c.status === "requested" ? (canDecide ? ["accepted" as const] : []) : partnerNext(c.status, c.serviceType, c.quotedPriceOre, latestQuote(c.quotes)?.status ?? null);
              const overdue = col !== "collected" && now - Date.parse(c.statusChangedAt) > OVERDUE_DAYS * 86400000;
              const price = c.approvedPriceOre ?? c.quotedPriceOre;
              return (
                <article key={c.id} className={`flex flex-col gap-2 rounded-card border border-border border-l-4 bg-background p-3 ${COLOR[col]}`}>
                  <p className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong>{c.reference.replace(/^RNM-\d{4}-0*/, "#")}</strong>
                      <span className="rounded-full bg-card px-2 text-xs font-semibold">{tj(`serviceTypes.${c.serviceType}`)}</span>
                    </span>
                    <span className={`text-xs ${overdue ? "font-semibold text-danger" : "text-muted"}`}>{overdue ? "⚠ " : ""}{age(c.statusChangedAt)}</span>
                  </p>
                  {adminView ? <p className="text-xs font-semibold text-primary">{c.shop}</p> : null}
                  {c.order ? (
                    <p className="text-xs font-semibold">
                      {t("order", { number: c.order.order_number })}
                      {c.order.discount_percent_bp ? ` · ${t("discount", { code: c.order.discount_code ?? "", pct: c.order.discount_percent_bp / 100 })}` : ""}
                    </p>
                  ) : null}
                  <p className="break-words"><strong>{c.contactName}</strong>{" "}
                    <a href={`tel:${c.contactPhone.replace(/[^+\d]/g, "")}`} className="text-primary underline">{c.contactPhone}</a></p>
                  <div className="rounded-lg bg-card p-2 text-sm">
                    <p className="font-semibold">{[c.brand, c.deviceModel].filter(Boolean).join(" ")}</p>
                    <p>{c.category}</p>
                    <p className="mt-1 line-clamp-3 break-words text-muted">{c.problem}</p>
                    {c.preferredTime ? <p className="mt-1 text-xs">{t("preferred", { when: time.format(new Date(c.preferredTime)) })}</p> : null}
                  </div>
                  {overdue ? <p className="rounded-lg bg-danger-soft p-2 text-xs font-semibold text-danger">{t("overdue", { days: OVERDUE_DAYS })}</p> : null}
                  {price != null ? <p className="font-bold">{formatKr(price, locale)}</p> : <p className="text-sm text-muted">{tj("priceOnQuoteShort")}</p>}
                  {c.status !== "requested" && !adminView ? (
                    <form action={setJobPaid} className="flex flex-wrap items-center gap-2 text-xs">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="jobId" value={c.id} />
                      <input type="hidden" name="partnerId" value={partnerId} />
                      <input type="hidden" name="back" value="board" />
                      <input type="hidden" name="paid" value={c.paidAt ? "0" : "1"} />
                      {c.paidAt ? (
                        <>
                          <span className="rounded-full bg-emerald-100 px-2 py-1 font-semibold text-emerald-800">✓ {t("paid")}</span>
                          <span className="text-muted">{time.format(new Date(c.paidAt))}</span>
                          <button type="submit" className="min-h-11 underline">{t("undo")}</button>
                        </>
                      ) : (
                        <>
                          <span className="rounded-full bg-orange-100 px-2 py-1 font-semibold text-orange-800">● {t("due")}</span>
                          <button type="submit" className="min-h-11 rounded-full bg-orange-600 px-3 font-semibold text-white">{t("registerPayment")}</button>
                        </>
                      )}
                    </form>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {next.slice(0, 1).map((s) => (
                      <form key={s} action={changeJobStatus} className="flex-1">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="jobId" value={c.id} />
                        <input type="hidden" name="partnerId" value={partnerId} />
                        <input type="hidden" name="back" value="board" />
                        <input type="hidden" name="status" value={s} />
                        <button type="submit" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-3 font-semibold text-primary-foreground hover:bg-primary-hover">
                          ▶ {tj(`action.${s}`)}
                        </button>
                      </form>
                    ))}
                    <Link href={adminView ? { pathname: "/admin/jobs", query: { show: "open" } } : { pathname: "/booking", query: { id: c.id } }} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold"
                      aria-label={t("openFor", { ref: c.reference })}>{t("open")}</Link>
                  </div>
                </article>
              );
            }) : <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted">{t("empty")}</p>}
          </section>
        ))}
      </div>
      <p className="text-sm"><Link href={adminView ? "/admin/jobs" : { pathname: "/partner/jobs", query: { id: partnerId } }} className="font-semibold text-primary underline">{t("listView")}</Link></p>
    </>
  );
}
