import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";
import { PrintButton } from "../../../parts/order/invoice/PrintButton";

// Packing slip for one parts order (admins only): who, where, which parts,
// with tick boxes. No prices. Printed from the admin's order list.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/parts/slip">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminParts" });
  return { title: t("packingSlip"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/parts/slip">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-10 sm:px-6">
      <Suspense fallback={null}><Slip locale={locale} searchParams={searchParams} /></Suspense>
    </div>
  );
}

type SlipOrder = {
  reference: string; created_at: string; delivery: string; contact_name: string; contact_phone: string; contact_email: string | null;
  buyer_company: string | null; ship_address: string | null; ship_postcode: string | null; ship_city: string | null; ship_country: string;
  shipping_carrier: string | null; tracking: string | null; supplier_order_ref: string | null;
  items: { line: number; name: string; sku: string | null; quantity: number; direct: boolean }[];
};

async function Slip({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireArea("admin", locale);
  const sp = await searchParams;
  const id = typeof sp.id === "string" && UUID.test(sp.id) ? sp.id : "";
  if (!id) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("parts_orders")
    .select("reference, created_at, delivery, contact_name, contact_phone, contact_email, buyer_company, ship_address, ship_postcode, ship_city, ship_country, shipping_carrier, tracking, supplier_order_ref, items:parts_order_items(line, name, sku, quantity, direct)")
    .eq("id", id).maybeSingle();
  const o = data as SlipOrder | null;
  if (!o) notFound();
  const t = await getTranslations({ locale, namespace: "AdminParts" });
  const c = SITE.company;
  const day = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "long", timeZone: "Europe/Copenhagen" }).format(new Date(o.created_at));
  // Lines sent straight from the supplier are not packed here.
  const sorted = [...o.items].sort((a, b) => a.line - b.line);
  const items = o.delivery === "shipping" ? sorted.filter((i) => !i.direct) : sorted;
  const direct = sorted.length - items.length;
  return (
    <>
      <PrintButton label={t("print")} />
      <article className="flex flex-col gap-6 rounded-2xl border border-border bg-white p-6 text-ink print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{t("packingSlip")}</h1>
            <p className="text-lg font-semibold">{o.reference}</p>
            <p className="text-sm text-muted">{day}</p>
          </div>
          <p className="text-right text-sm">{c.name}<br />{c.street}<br />{c.postcode} {c.city}<br />{c.phone}</p>
        </header>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-muted">{o.delivery === "shipping" ? t("slipShipTo") : t("slipPickupBy")}</h2>
            <p>{o.buyer_company ? <>{o.buyer_company}<br /></> : null}{o.contact_name}<br />
              {o.delivery === "shipping" ? <>{o.ship_address}<br />{o.ship_postcode} {o.ship_city}{o.ship_country !== "DK" ? `, ${o.ship_country}` : ""}<br /></> : null}
              {o.contact_phone}{o.contact_email ? <><br />{o.contact_email}</> : null}</p>
          </div>
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-muted">{t("slipDelivery")}</h2>
            <p>{o.delivery === "shipping" ? (o.shipping_carrier ?? t("shipping")) : t("pickup")}
              {o.tracking ? <><br />{t("tracking")}: {o.tracking}</> : null}
              {o.supplier_order_ref ? <><br />{t("supplierRef")}: {o.supplier_order_ref}</> : null}</p>
          </div>
        </div>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-ink text-left">
              <th scope="col" className="w-10 py-2">✓</th>
              <th scope="col" className="py-2">{t("slipItem")}</th>
              <th scope="col" className="py-2">SKU</th>
              <th scope="col" className="py-2 text-right">{t("slipQty")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.line} className="border-b border-border">
                <td className="py-2"><span aria-hidden className="inline-block h-4 w-4 rounded border-2 border-ink" /></td>
                <td className="py-2">{i.name}</td>
                <td className="py-2">{i.sku ?? "—"}</td>
                <td className="py-2 text-right font-bold">{i.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-muted">{t("slipTotal", { count: items.reduce((n, i) => n + i.quantity, 0) })}</p>
        {direct ? <p className="text-sm font-semibold">{t("slipDirect", { count: direct })}</p> : null}
      </article>
    </>
  );
}
