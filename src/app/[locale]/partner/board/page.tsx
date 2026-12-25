import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { KIOSK_STEPS, isLate, shopStep, showCode } from "@/lib/kiosk/codes";
import { loadJobKiosks } from "@/lib/kiosk/load";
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
const ICON: Record<Column, string> = { new: "📥", diagnosing: "🔍", approval: "⏳", repairing: "🔧", ready: "✅", collected: "⭐" };
const TEXT: Record<Column, string> = {
  new: "text-sky-700", diagnosing: "text-amber-700", approval: "text-orange-700",
  repairing: "text-indigo-700", ready: "text-emerald-700", collected: "text-violet-700",
};
const BADGE: Record<Column, string> = {
  new: "bg-sky-700", diagnosing: "bg-amber-600", approval: "bg-orange-600",
  repairing: "bg-indigo-600", ready: "bg-emerald-700", collected: "bg-violet-600",
};
const GRADIENT: Record<Column, string> = {
  new: "from-sky-600 to-cyan-700", diagnosing: "from-amber-500 to-orange-600", approval: "from-orange-500 to-red-500",
  repairing: "from-indigo-500 to-blue-700", ready: "from-emerald-500 to-teal-700", collected: "from-violet-500 to-purple-700",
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
    <div className="flex w-full flex-1 flex-col">
      <Suspense fallback={null}>
        <Board locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Board({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  await connection();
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
  const tk = await getTranslations({ locale, namespace: "KioskJob" });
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
  const kiosks = await loadJobKiosks(cards.map((c) => c.id));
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
  const clock = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { timeStyle: "short", timeZone: "Europe/Copenhagen" }).format(new Date(now));
  const chip = "inline-flex min-h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 shadow-sm";
  const pill = "inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700";
  const iconBtn = "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-lg shadow-sm hover:bg-slate-50";
  const filterHref = (s: string) => ({ pathname: "/partner/board" as const, query: { ...(partnerId ? { id: partnerId } : {}), ...(s ? { svc: s } : {}), ...(q ? { q } : {}) } });
  const svcIcon: Record<string, string> = { dropoff: "🏪", pickup: "🚚", home_visit: "🏠" };

  return (
    <div className="flex flex-1 flex-col gap-4 bg-slate-100 pb-8 text-slate-900">
      <LiveRefresh sources={[adminView ? { table: "repair_jobs" } : { table: "repair_jobs", filter: `partner_id=eq.${partnerId}` }, { table: "repair_job_quotes" }]} label={t("updated")} />
      <header className="flex flex-wrap items-center gap-4 bg-gradient-to-r from-teal-900 to-slate-800 px-4 py-3 text-white sm:px-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500 text-2xl">🛠️</span>
          <div>
            <h1 className="text-xl font-bold leading-tight">{t("title")}</h1>
            <p className="text-sm text-teal-100">{membership?.displayName ?? t("allShops")}</p>
          </div>
        </div>
        <form method="get" className="flex min-w-0 flex-1 justify-center" role="search">
          {partnerId ? <input type="hidden" name="id" value={partnerId} /> : null}
          {svc ? <input type="hidden" name="svc" value={svc} /> : null}
          <label htmlFor="board-q" className="sr-only">{t("search")}</label>
          <input id="board-q" name="q" defaultValue={q} placeholder={t("search")}
            className="min-h-11 w-full max-w-2xl rounded-xl border border-white/20 bg-white/10 px-4 text-base text-white placeholder:text-teal-100/80 focus:bg-white focus:text-slate-900" />
        </form>
        <div className="flex items-center gap-2 text-sm">
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />{t("live")} · {clock}</span>
          <Link href={filterHref(svc)} locale="da" className={`inline-flex h-11 min-w-11 items-center justify-center rounded-full px-3 font-bold ${locale === "da" ? "bg-white text-slate-900" : "text-white"}`}>DA</Link>
          <Link href={filterHref(svc)} locale="en" className={`inline-flex h-11 min-w-11 items-center justify-center rounded-full px-3 font-bold ${locale === "en" ? "bg-white text-slate-900" : "text-white"}`}>EN</Link>
          <Link href={filterHref(svc)} aria-label={t("refresh")} className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-lg">⟳</Link>
          {partnerId ? <Link href={{ pathname: "/partner/settings", query: { id: partnerId } }} aria-label={t("settings")} className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-lg">⚙️</Link> : null}
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6">
        <ul className="flex flex-wrap gap-2">
          {COLUMNS.map((c) => (
            <li key={c} className={chip}><span aria-hidden="true">{ICON[c]}</span><span className={`text-lg font-bold ${TEXT[c]}`}>{by.get(c)!.length}</span>{t(`col.${c}`)}</li>
          ))}
          <li className="inline-flex min-h-11 items-center rounded-2xl bg-orange-100 px-4 text-sm font-bold text-orange-700">● {t("paymentDue", { count: due })}</li>
        </ul>
        <nav aria-label={t("filter")} className="flex flex-wrap items-center gap-2">
          {["", "dropoff", "pickup", "home_visit"].map((s) => (
            <Link key={s || "all"} href={filterHref(s)} aria-current={s === svc ? "true" : undefined}
              className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-4 text-sm font-semibold ${s === svc ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"}`}>
              {s ? <span aria-hidden="true">{svcIcon[s]}</span> : null}{s ? tj(`serviceTypes.${s}`) : t("all")}
            </Link>
          ))}
          <span className="text-sm text-slate-500">{t("today", { count: today })}</span>
        </nav>
      </div>

      <div className="flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:px-6">
        {COLUMNS.map((col) => (
          <section key={col} aria-labelledby={`col-${col}`} className="flex min-w-[19rem] flex-1 basis-0 snap-start flex-col gap-3 rounded-3xl border border-slate-200 bg-white/70 p-3">
            <div className="px-1 pt-1">
              <h2 id={`col-${col}`} className="flex items-center gap-2 text-lg font-bold">
                <span aria-hidden="true">{ICON[col]}</span>{t(`col.${col}`)}
                <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs text-white ${BADGE[col]}`}>{by.get(col)!.length}</span>
              </h2>
              <p className="text-sm text-slate-500">{t(`hint.${col}`)}</p>
            </div>
            {by.get(col)!.length ? by.get(col)!.map((c) => {
              const next = adminView ? [] : c.status === "requested" ? (canDecide ? ["accepted" as const] : []) : partnerNext(c.status, c.serviceType, c.quotedPriceOre, latestQuote(c.quotes)?.status ?? null).filter((s) => !kiosks.has(c.id) || !KIOSK_STEPS.includes(s));
              const kiosk = kiosks.get(c.id);
              const late = kiosk ? isLate(kiosk.due_at, kiosk.stage, now) : false;
              const overdue = col !== "collected" && now - Date.parse(c.statusChangedAt) > OVERDUE_DAYS * 86400000;
              const price = c.approvedPriceOre ?? c.quotedPriceOre;
              const days = Math.floor((now - Date.parse(c.statusChangedAt)) / 86400000);
              return (
                <article key={c.id} className={`flex flex-col gap-3 rounded-2xl border border-l-4 bg-white p-4 shadow-sm ${COLOR[col]} ${col === "new" ? "ring-2 ring-orange-200" : "border-slate-200"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="text-xl">{c.reference.replace(/^RNM-\d{4}-0*/, "#")}</strong>
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800"><span aria-hidden="true">{svcIcon[c.serviceType]}</span>{tj(`serviceTypes.${c.serviceType}`)}</span>
                    </span>
                    <span className={`whitespace-nowrap text-xs ${overdue ? "font-bold text-red-600" : "text-slate-500"}`}>{overdue ? `⚠ ${t("ageDays", { n: days })}` : age(c.statusChangedAt)}</span>
                  </div>
                  {adminView ? <p className="-mt-2 text-xs font-semibold text-teal-700">{c.shop}</p> : null}
                  {c.order ? (
                    <p className="-mt-2 text-xs font-semibold text-slate-600">
                      {t("order", { number: c.order.order_number })}
                      {c.order.discount_percent_bp ? ` · ${t("discount", { code: c.order.discount_code ?? "", pct: c.order.discount_percent_bp / 100 })}` : ""}
                    </p>
                  ) : null}
                  <p className="break-words"><strong>{c.contactName}</strong>{" "}
                    <a href={`tel:${c.contactPhone.replace(/[^+\d]/g, "")}`} className="text-teal-700">{c.contactPhone}</a></p>
                  {overdue ? (
                    <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">📅 {t("overdue", { days: OVERDUE_DAYS })}</p>
                  ) : null}
                  {kiosk ? (
                    <p className={`rounded-xl p-3 text-sm font-semibold ${late ? "bg-red-50 text-red-700" : "bg-teal-50 text-teal-900"}`}>
                      {tk(`shop.${shopStep(kiosk.stage, c.status, latestQuote(c.quotes)?.status === "declined")}`, { kiosk: kiosk.name })}
                      {kiosk.due_at && (kiosk.stage === "at_kiosk" || kiosk.stage === "with_technician") ? <span className="block">{tk(late ? "late" : "due", { date: time.format(new Date(kiosk.due_at)) })}</span> : null}
                      {kiosk.code && (kiosk.stage === "at_kiosk" || kiosk.stage === "with_technician") ? <span className="block">{tk("shopCode", { code: showCode(kiosk.code) })}</span> : null}
                    </p>
                  ) : null}
                  <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
                    <p className="flex items-center gap-2 font-semibold"><span aria-hidden="true">📱</span>{[c.brand, c.deviceModel].filter(Boolean).join(" ") || c.category}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <span className={pill}>{c.category}</span>
                      {c.brand ? <span className={pill}>{c.brand}</span> : null}
                      {c.preferredTime ? <span className={pill}>{t("preferred", { when: time.format(new Date(c.preferredTime)) })}</span> : null}
                    </div>
                  </div>
                  {c.problem ? <p className="flex gap-2 break-words rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><span aria-hidden="true">💬</span><span className="line-clamp-4">{c.problem}</span></p> : null}
                  {price != null ? <p className="text-lg font-bold text-orange-700">{formatKr(price, locale)}</p> : <p className="text-sm text-slate-500">{tj("priceOnQuoteShort")}</p>}
                  {c.status !== "requested" && !adminView ? (
                    <form action={setJobPaid} className="flex flex-wrap items-center gap-2 text-xs">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="jobId" value={c.id} />
                      <input type="hidden" name="partnerId" value={partnerId} />
                      <input type="hidden" name="back" value="board" />
                      <input type="hidden" name="paid" value={c.paidAt ? "0" : "1"} />
                      {c.paidAt ? (
                        <>
                          <span className="rounded-full bg-blue-50 px-3 py-1 font-semibold text-blue-700">✓ {t("paid")}</span>
                          <span className="text-slate-500">{time.format(new Date(c.paidAt))}</span>
                          <button type="submit" className="min-h-11 px-1 text-slate-500 underline">{t("undo")}</button>
                        </>
                      ) : (
                        <>
                          <span className="rounded-full bg-orange-100 px-3 py-1 font-semibold text-orange-700">● {t("due")}</span>
                          <button type="submit" className="min-h-11 rounded-full bg-gradient-to-r from-orange-500 to-red-500 px-4 font-semibold text-white shadow">💳 {t("registerPayment")}</button>
                        </>
                      )}
                    </form>
                  ) : adminView && c.paidAt ? <p className="text-xs font-semibold text-blue-700">✓ {t("paid")}</p> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {next.slice(0, 1).map((s) => (
                      <form key={s} action={changeJobStatus} className="min-w-[11rem] flex-1">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="jobId" value={c.id} />
                        <input type="hidden" name="partnerId" value={partnerId} />
                        <input type="hidden" name="back" value="board" />
                        <input type="hidden" name="status" value={s} />
                        <button type="submit" className={`inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r px-3 text-sm font-bold leading-tight text-white shadow ${GRADIENT[col]}`}>
                          ▶ {tj(`action.${s}`)}
                        </button>
                      </form>
                    ))}
                    {!next.length ? <span className="flex-1" /> : null}
                    <Link href={{ pathname: "/booking", query: { id: c.id }, hash: "messages" }} aria-label={t("messages")} title={t("messages")} className={iconBtn}>💬</Link>
                    <Link href={{ pathname: "/booking", query: { id: c.id }, hash: "media-heading" }} aria-label={t("photos")} title={t("photos")} className={iconBtn}>🖼️</Link>
                    <Link href={{ pathname: "/booking", query: { id: c.id } }} aria-label={t("openFor", { ref: c.reference })} title={t("open")} className={iconBtn}>🧾</Link>
                  </div>
                </article>
              );
            }) : <p className="rounded-2xl border-2 border-dashed border-slate-200 p-6 text-center text-slate-400">{t("empty")}</p>}
          </section>
        ))}
      </div>
      <p className="px-4 text-sm sm:px-6"><Link href={adminView ? "/admin/jobs" : { pathname: "/partner/jobs", query: { id: partnerId } }} className="font-semibold text-teal-700 underline">{t("listView")}</Link></p>
    </div>
  );
}
