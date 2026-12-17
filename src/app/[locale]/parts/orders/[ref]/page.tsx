import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { formatKr } from "@/lib/partners/services";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";
import { type Delivery, type Direct, trackerIndex, trackerSteps } from "@/lib/parts/steps";

// Order tracker: where a parts order is (timeline), what is in it, the
// shipment and the invoice. Opened by the buyer (signed in), an admin, or
// anyone with the link from the e-mails (?t=<token>); the database checks it.

type Track = {
  id: string; reference: string; status: string; delivery: Delivery; created_at: string; subtotal_ore: number; shipping_ore: number;
  total_ore: number; reverse_charge: boolean; invoice_no: number | null; carrier: string | null; tracking: string | null;
  tracking_url: string | null; ship_city: string | null; token: string;
  direct: Direct; direct_carrier: string | null; direct_tracking: string | null; direct_tracking_url: string | null;
  items: { name: string; sku: string | null; qty: number; unit_ore: number; direct: boolean }[];
  events: { status: string; at: string }[];
};

export async function generateMetadata({ params }: PageProps<"/[locale]/parts/orders/[ref]">): Promise<Metadata> {
  const p = await params;
  const t = await getTranslations({ locale: toLocale(p.locale), namespace: "PartsTrack" });
  return { title: t("metaTitle", { ref: decodeURIComponent(p.ref).slice(0, 40) }), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

// Order numbers are only known at request time; one placeholder lets the page shell be built.
export function generateStaticParams() {
  return [{ ref: "RNM-P000000" }];
}

export default function Page({ params, searchParams }: PageProps<"/[locale]/parts/orders/[ref]">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={null}><Params params={params} searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Params({ params, searchParams }: { params: Promise<{ locale: string; ref: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await params;
  const locale = toLocale(p.locale);
  setRequestLocale(locale);
  return <Body locale={locale} reference={decodeURIComponent(p.ref)} searchParams={searchParams} />;
}

async function Body({ locale, reference, searchParams }: { locale: Locale; reference: string; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ref = /^[A-Za-z0-9-]{3,40}$/.test(reference) ? reference.toUpperCase() : "";
  const token = typeof sp.t === "string" && /^[0-9a-f]{64}$/.test(sp.t) ? sp.t : null;
  if (!ref) notFound();
  const supabase = await createClient();
  const { data } = await supabase.rpc("parts_track", { p_ref: ref, p_token: token });
  const o = data as Track | null;
  if (!o) {
    if (!token && !(await getUserAccess())) {
      return redirect({ href: { pathname: "/login", query: { next: `/${locale}/parts/orders/${encodeURIComponent(ref)}` } }, locale });
    }
    notFound();
  }
  const t = await getTranslations({ locale, namespace: "PartsTrack" });
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  // Latest time each status was reached.
  const at = new Map(o.events.map((e) => [e.status, e.at]));
  const direct: Direct = o.direct ?? "none";
  const steps = trackerSteps(o.delivery, direct);
  const now = trackerIndex(o.status, o.delivery, direct);
  const label = (s: string) => (s === "completed" ? t(o.delivery === "shipping" ? "steps.delivered" : "steps.pickedUp") : t(`steps.${s as "paid"}`));
  const c = SITE.company;
  const signedIn = Boolean(await getUserAccess());
  const pdf = `/api/parts/invoice?${new URLSearchParams({ ref: o.reference, lang: locale, ...(token ? { t: token } : {}) })}`;
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="page-title">{t("title", { ref: o.reference })}</h1>
        <p className="text-muted">{t("placed", { date: when.format(new Date(o.created_at)) })}</p>
      </div>

      {o.status === "cancelled" ? (
        <p role="status" className="alert-danger">{t("cancelledText")}</p>
      ) : (
        <section aria-labelledby="track-steps" className="surface flex flex-col gap-4 p-5 sm:p-6">
          <h2 id="track-steps" className="text-lg font-semibold">{t("timeline")}</h2>
          {direct !== "none" ? <p className="text-sm text-muted">{t(direct === "all" ? "directAllNote" : "directSomeNote")}</p> : null}
          <ol className="flex flex-col">
            {steps.map((s, i) => {
              const done = i <= now;
              const current = i === now;
              const time = at.get(s) ?? (s === "awaiting_payment" ? o.created_at : null);
              return (
                <li key={s} aria-current={current ? "step" : undefined} className="relative flex gap-4 pb-5 last:pb-0">
                  {i < steps.length - 1 ? <span aria-hidden className={`absolute left-[0.9rem] top-8 h-[calc(100%-1.5rem)] w-0.5 ${i < now ? "bg-[#15803d]" : "bg-border"}`} /> : null}
                  <span aria-hidden className={`relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 text-sm font-bold ${done ? "border-[#15803d] bg-[#15803d] text-white" : "border-border bg-background text-muted"} ${current ? "ring-4 ring-[#15803d]/20" : ""}`}>
                    {done ? "✓" : i + 1}
                  </span>
                  <span className="flex flex-col">
                    <span className={done ? "font-semibold text-ink" : "text-muted"}>{label(s)}<span className="sr-only">{done ? ` – ${t("done")}` : ` – ${t("notYet")}`}</span></span>
                    {done && time ? <span className="text-sm text-muted">{when.format(new Date(time))}</span> : null}
                    {current && s === "shipped" && o.tracking ? (
                      <span className="mt-1 text-sm">
                        {o.carrier ? `${o.carrier} · ` : ""}{t("tracking")}: <strong>{o.tracking}</strong>{" "}
                        {o.tracking_url ? <a href={o.tracking_url} target="_blank" rel="noopener noreferrer" className="link">{t("followParcel")}</a> : null}
                      </span>
                    ) : null}
                    {current && s === "ready" ? <span className="mt-1 text-sm">{t("pickupAt", { shop: `${c.name}, ${c.street}, ${c.postcode} ${c.city}` })}</span> : null}
                  </span>
                </li>
              );
            })}
          </ol>
          {o.direct_tracking ? (
            <p className="text-sm">{t("directParcel")}: {o.direct_carrier ? `${o.direct_carrier} · ` : ""}{t("tracking")}: <strong>{o.direct_tracking}</strong>{" "}
              {o.direct_tracking_url ? <a href={o.direct_tracking_url} target="_blank" rel="noopener noreferrer" className="link">{t("followParcel")}</a> : null}</p>
          ) : null}
          {o.status !== "shipped" && o.tracking ? (
            <p className="text-sm">{o.carrier ? `${o.carrier} · ` : ""}{t("tracking")}: <strong>{o.tracking}</strong>{" "}
              {o.tracking_url ? <a href={o.tracking_url} target="_blank" rel="noopener noreferrer" className="link">{t("followParcel")}</a> : null}</p>
          ) : null}
        </section>
      )}

      <section aria-labelledby="track-items" className="surface flex flex-col gap-2 p-5 sm:p-6">
        <h2 id="track-items" className="text-lg font-semibold">{t("items")}</h2>
        <ul className="flex flex-col gap-2">
          {o.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-3">
              <span>{i.qty} × {i.name}{i.sku ? <span className="block text-xs text-muted">{i.sku}</span> : null}{direct === "some" && i.direct ? <span className="block text-xs text-muted">{t("directItem")}</span> : null}</span>
              <span className="whitespace-nowrap">{formatKr(i.unit_ore * i.qty, locale)}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3">
            <span>{o.delivery === "shipping" ? `${t("shipping")}${o.carrier ? ` (${o.carrier})` : ""}` : t("pickup")}</span>
            <span>{o.shipping_ore ? formatKr(o.shipping_ore, locale) : t("free")}</span>
          </li>
          <li className="flex justify-between border-t border-border pt-2 font-bold"><span>{t("total")}</span><span>{formatKr(o.total_ore, locale)}</span></li>
        </ul>
      </section>

      <div className="flex flex-wrap gap-3">
        {o.invoice_no ? (
          <a href={pdf} className="btn-primary" download>{t("downloadInvoice", { no: o.invoice_no })}</a>
        ) : o.status !== "cancelled" ? <p className="text-sm text-muted">{t("invoiceLater")}</p> : null}
        {signedIn ? <Link href={{ pathname: "/parts/order", query: { id: o.id } }} className="btn-outline">{t("orderPage")}</Link> : null}
        {signedIn ? <Link href="/parts/order" className="btn-outline">{t("myOrders")}</Link> : null}
      </div>
      <p className="text-sm text-muted">{t("help")} <Link href="/support" className="link">{t("contact")}</Link></p>
    </>
  );
}
