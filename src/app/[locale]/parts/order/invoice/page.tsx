import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { renderInvoice } from "@/lib/parts/invoice";
import { invoiceLabels, loadCreditData, loadInvoiceData } from "@/lib/parts/mail";
import { PrintButton } from "./PrintButton";

// The invoice for a parts order, to read or print. Only the buyer, the
// seller shop and admins may open it (checked with the visitor's own access).
// ?credit=<return id>: the credit note for a refunded return of that order.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({ params }: PageProps<"/[locale]/parts/order/invoice">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "PartsInvoice" });
  return { title: t("invoice"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/parts/order/invoice">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-10 sm:px-6">
      <Suspense fallback={null}><Body locale={locale} searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" && UUID.test(sp.id) ? sp.id : "";
  if (!id) notFound();
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/parts/order/invoice?id=${id}` } }, locale });
  const supabase = await createClient();
  const { data: mine } = await supabase.from("parts_orders").select("id").eq("id", id).maybeSingle();
  const db = createServiceClient();
  if (!mine || !db) notFound();
  const t = await getTranslations({ locale, namespace: "PartsInvoice" });
  const creditId = typeof sp.credit === "string" && UUID.test(sp.credit) ? sp.credit : "";
  if (creditId) {
    // The visitor must see the return (own or admin) and it must belong to this order.
    const { data: ret } = await supabase.from("parts_returns").select("id").eq("id", creditId).eq("order_id", id).maybeSingle();
    const credit = ret ? await loadCreditData(db, creditId, locale) : null;
    if (!credit) notFound();
    return <Doc html={renderInvoice(credit.data, credit.labels, locale).html} id={id} back={t("back")} print={t("print")} />;
  }
  const loaded = await loadInvoiceData(db, id, locale);
  if (!loaded) notFound();
  if (!loaded.data.invoiceNo) {
    return (
      <>
        <p className="surface p-6">{t("notYet")}</p>
        <Link href={{ pathname: "/parts/order", query: { id } }} className="link">{t("back")}</Link>
      </>
    );
  }
  const doc = renderInvoice(loaded.data, await invoiceLabels(locale), locale);
  return <Doc html={doc.html} id={id} back={t("back")} print={t("print")} />;
}

function Doc({ html, id, back, print }: { html: string; id: string; back: string; print: string }) {
  // Only the invoice block; every value in it is escaped by renderInvoice.
  const body = html.slice(html.indexOf("<div"), html.lastIndexOf("</div>") + 6);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={{ pathname: "/parts/order", query: { id } }} className="link">{back}</Link>
        <PrintButton label={print} />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border bg-white" dangerouslySetInnerHTML={{ __html: body }} />
    </>
  );
}
