import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { dateTimeFormat } from "@/lib/jobs/load";
import type { JobStatus } from "@/lib/jobs/status";
import { type KioskAction, type KioskStage, isKioskBlock, isLate } from "@/lib/kiosk/codes";
import { kioskAdminAction, saveKiosk } from "@/lib/kiosk/admin-actions";
import { formatKr } from "@/lib/partners/services";
import { createClient } from "@/lib/supabase/server";
import { FormMessage } from "@/components/auth/FormParts";
import KioskLinkButton from "@/components/kiosk/KioskLinkButton";
import LiveRefresh from "@/components/live/LiveRefresh";
import { PendingButton } from "@/components/site/PendingButton";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/kiosks">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminKiosks" });
  return { title: t("title"), robots: { index: false } };
}

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/kiosks">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminKiosks">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

const INPUT = "min-h-11 w-full min-w-0 rounded-lg border border-muted bg-background px-3 text-base font-normal text-foreground";
const LABEL = "flex min-w-0 flex-col gap-1 text-sm font-semibold";

type Kiosk = {
  id: string; name: string; street: string; postcode: string; city: string; phone: string | null; email: string | null; hours_note: string | null;
  commission_kind: "percent" | "fixed"; percent_bp: number | null; fixed_ore: number | null; turnaround_hours: number; active: boolean;
  last_seen_at: string | null; has_key: boolean; partner_ids: string[]; open: number; done: number; unpaid_ore: number; paid_ore: number;
};
type Handover = {
  job_id: string; reference: string; device: string; customer: string; shop: string; kiosk: string; stage: KioskStage; job_status: JobStatus;
  due_at: string | null; handed_at: string | null; action: KioskAction | null; blocked: string | null; commission_ore: number | null; commission_paid_at: string | null;
};

const nowMs = () => Date.now();

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "AdminKiosks" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const supabase = await createClient();
  const [kiosks, open, closed, shops] = await Promise.all([
    supabase.rpc("admin_kiosks"),
    supabase.rpc("admin_kiosk_handovers", { p_open: true }),
    supabase.rpc("admin_kiosk_handovers", { p_open: false }),
    supabase.from("partners").select("id, display_name").eq("status", "approved").eq("offers_dropoff", true).order("display_name"),
  ]);
  const failed = kiosks.error ?? open.error ?? closed.error ?? shops.error;
  if (failed) console.error("admin kiosks load failed", failed.code);
  const list = (kiosks.data ?? []) as Kiosk[];
  const shopList = (shops.data ?? []) as { id: string; display_name: string }[];
  const openRows = (open.data ?? []) as Handover[];
  const closedRows = (closed.data ?? []) as Handover[];
  const date = dateTimeFormat(locale);
  const now = nowMs();

  const button = (id: string, what: string, label: string, extra?: React.ReactNode) => (
    <form action={kioskAdminAction}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="what" value={what} />
      {extra}
      <PendingButton className="btn-outline" pendingLabel={t("working")}>{label}</PendingButton>
    </form>
  );
  const form = (k?: Kiosk) => (
    <form action={saveKiosk} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      {k ? <input type="hidden" name="id" value={k.id} /> : null}
      <label className={LABEL}>{t("name")}<input name="name" required minLength={2} maxLength={100} defaultValue={k?.name} className={INPUT} /></label>
      <label className={LABEL}>{t("street")}<input name="street" required minLength={2} maxLength={200} defaultValue={k?.street} className={INPUT} /></label>
      <label className={LABEL}>{t("postcode")}<input name="postcode" required inputMode="numeric" pattern="\d{4}" maxLength={4} defaultValue={k?.postcode} className={INPUT} /></label>
      <label className={LABEL}>{t("city")}<input name="city" required maxLength={100} defaultValue={k?.city} className={INPUT} /></label>
      <label className={LABEL}>{t("phone")}<input name="phone" type="tel" maxLength={32} defaultValue={k?.phone ?? ""} className={INPUT} /></label>
      <label className={LABEL}>{t("email")}<input name="email" type="email" maxLength={200} defaultValue={k?.email ?? ""} className={INPUT} /></label>
      <label className={`${LABEL} sm:col-span-2`}>{t("hoursNote")}<input name="hoursNote" maxLength={300} defaultValue={k?.hours_note ?? ""} className={INPUT} /></label>
      <label className={LABEL}>{t("kind")}
        <select name="kind" defaultValue={k?.commission_kind ?? "fixed"} className={INPUT}>
          <option value="fixed">{t("kindFixed")}</option><option value="percent">{t("kindPercent")}</option>
        </select></label>
      <label className={LABEL}>{t("amount")}<input name="amount" required inputMode="decimal" maxLength={9}
        defaultValue={k ? (k.commission_kind === "percent" ? k.percent_bp! : k.fixed_ore!) / 100 : ""} className={INPUT} /></label>
      <label className={LABEL}>{t("hours")}<input name="hours" type="number" required min={1} max={720} defaultValue={k?.turnaround_hours ?? ""} className={INPUT} /></label>
      <label className="flex min-h-11 items-center gap-2 self-end font-semibold"><input type="checkbox" name="active" value="1" defaultChecked={k?.active ?? true} className="h-5 w-5" />{t("active")}</label>
      <fieldset className="flex flex-col gap-1 sm:col-span-2">
        <legend className="text-sm font-semibold">{t("shops")}</legend>
        <p className="text-sm text-muted">{t("shopsHelp")}</p>
        {shopList.map((s) => (
          <label key={s.id} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name="shops" value={s.id} defaultChecked={k ? k.partner_ids.includes(s.id) : shopList.length === 1} className="h-5 w-5" />{s.display_name}
          </label>
        ))}
      </fieldset>
      <div><PendingButton className="btn-primary" pendingLabel={t("working")}>{k ? t("save") : t("create")}</PendingButton></div>
    </form>
  );

  return (
    <>
      <LiveRefresh sources={[{ table: "repair_jobs" }]} label={t("updated")} />
      {sp.done ? <FormMessage tone="success">{t(sp.done === "paid" ? "donePaid" : sp.done === "saved" ? "doneSaved" : "doneUpdated")}</FormMessage> : null}
      {sp.error || failed ? <FormMessage tone="error">{t(sp.error === "fields" ? "errorFields" : sp.error === "changed" ? "errorChanged" : "errorGeneric")}</FormMessage> : null}

      <p>{t("contractNote")} <Link href="/admin/contracts" className="link">{t("contractLink")}</Link></p>

      <section aria-labelledby="k-open" className="flex flex-col gap-3">
        <h2 id="k-open" className="text-lg font-semibold">{t("openHeading", { count: openRows.length })}</h2>
        {openRows.length ? (
          <ul className="flex flex-col gap-3">
            {openRows.map((h) => {
              const late = isLate(h.due_at, h.stage, now);
              return (
                <li key={h.job_id} className={`surface flex flex-col gap-2 p-4 ${late ? "border-danger" : ""}`}>
                  <p className="font-semibold">
                    <Link href={{ pathname: "/booking", query: { id: h.job_id } }} className="link">{h.reference}</Link> · {t(`stage.${h.stage}`)} · {tj(`status.${h.job_status}`)}
                  </p>
                  <p className="text-sm">{h.device} · {h.customer} · {h.kiosk} → {h.shop}</p>
                  {h.due_at && h.stage !== "ready" ? <p className={`text-sm ${late ? "font-bold text-danger" : "text-muted"}`}>{t(late ? "late" : "due", { date: date.format(new Date(h.due_at)) })}</p> : null}
                  {isKioskBlock(h.blocked) ? <p className="text-sm text-muted">{t(`wait.${h.blocked}`)}</p> : null}
                  {(h.action && !h.blocked) || h.stage === "awaiting_dropoff" ? (
                    <details className="text-sm">
                      <summary className="min-h-11 py-2 font-semibold text-primary">{t("byHand")}</summary>
                      <p className="mb-2 text-muted">{t("byHandHelp")}</p>
                      <div className="flex flex-wrap gap-3">
                        {h.action && !h.blocked ? button(h.job_id, h.action, t(`step.${h.action}`)) : null}
                        {h.stage === "awaiting_dropoff" ? button(h.job_id, "remove", t("remove")) : null}
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : <p className="text-muted">{t("openEmpty")}</p>}
      </section>

      <section aria-labelledby="k-list" className="flex flex-col gap-3">
        <h2 id="k-list" className="text-lg font-semibold">{t("listHeading")}</h2>
        {list.map((k) => (
          <article key={k.id} className="surface flex flex-col gap-3 p-4">
            <div>
              <h3 className="font-semibold">{k.name}{k.active ? "" : ` · ${t("inactive")}`}</h3>
              <p className="text-sm text-muted">{k.street}, {k.postcode} {k.city}</p>
              <p className="text-sm">
                {k.commission_kind === "percent" ? t("ratePercent", { n: (k.percent_bp ?? 0) / 100 }) : t("rateFixed", { amount: formatKr(k.fixed_ore ?? 0, locale) })}
                {" · "}{t("counts", { open: k.open, done: k.done })}
              </p>
              <p className={`text-sm ${k.has_key && k.partner_ids.length ? "text-muted" : "font-semibold text-danger"}`}>
                {!k.has_key ? t("noLink") : !k.partner_ids.length ? t("noShops") : k.last_seen_at ? t("lastSeen", { date: date.format(new Date(k.last_seen_at)) }) : t("neverSeen")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-semibold">{t("owed", { amount: formatKr(k.unpaid_ore, locale) })}</p>
              {k.unpaid_ore > 0 ? button(k.id, "paid", t("markPaid"), <input type="hidden" name="total" value={k.unpaid_ore} />) : null}
              <span className="text-sm text-muted">{t("paidBefore", { amount: formatKr(k.paid_ore, locale) })}</span>
            </div>
            <KioskLinkButton id={k.id} locale={locale} hasKey={k.has_key} texts={{
              create: t(k.has_key ? "linkNew" : "linkCreate"), working: t("working"), warning: t("linkWarning"), once: t("linkOnce"),
              qr: t("linkQr"), copy: t("linkCopy"), copied: t("linkCopied"), error: t("errorGeneric"),
            }} />
            {k.has_key ? button(k.id, "close", t("linkClose")) : null}
            <details>
              <summary className="min-h-11 py-2 font-semibold text-primary">{t("edit")}</summary>
              {form(k)}
            </details>
          </article>
        ))}
        {list.length ? null : <p className="text-muted">{t("listEmpty")}</p>}
        <details className="surface p-4" open={!list.length}>
          <summary className="min-h-11 py-2 font-semibold">{t("add")}</summary>
          {form()}
        </details>
      </section>

      {closedRows.length ? (
        <details className="surface p-4">
          <summary className="min-h-11 py-2 font-semibold">{t("closedHeading", { count: closedRows.length })}</summary>
          <ul className="flex flex-col divide-y divide-border text-sm">
            {closedRows.map((h) => (
              <li key={h.job_id} className="py-2">
                <Link href={{ pathname: "/booking", query: { id: h.job_id } }} className="link">{h.reference}</Link> · {h.kiosk} · {h.stage === "awaiting_dropoff" ? tj(`status.${h.job_status}`) : t(`stage.${h.stage}`)}
                {h.handed_at ? ` · ${date.format(new Date(h.handed_at))}` : ""}
                {h.commission_ore ? ` · ${t("commission", { amount: formatKr(h.commission_ore, locale) })} · ${t(h.commission_paid_at ? "isPaid" : "isOwed")}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
