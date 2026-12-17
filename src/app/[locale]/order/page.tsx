import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { JOB_SELECT, toJob } from "@/lib/jobs/load";
import { StatusBadge } from "@/components/jobs/JobParts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({ params }: PageProps<"/[locale]/order">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Cart" });
  return { title: t("orderTitle"), robots: { index: false } };
}

export default async function OrderPage({ params, searchParams }: PageProps<"/[locale]/order">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={null}>
        <Order locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Order({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" && UUID.test(sp.id) ? sp.id : "";
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/order?id=${id}` } }, locale });
  if (!id) notFound();
  const t = await getTranslations({ locale, namespace: "Cart" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const supabase = await createClient();
  const [orderRes, jobsRes] = await Promise.all([
    supabase.from("repair_orders").select("order_number, payment_method, discount_code, discount_percent_bp, created_at").eq("id", id).maybeSingle(),
    supabase.from("repair_jobs").select(`${JOB_SELECT}, shop:partners(display_name)`).eq("order_id", id).order("created_at"),
  ]);
  const order = orderRes.data;
  if (!order) notFound();
  const jobs = (jobsRes.data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    const shop = (Array.isArray(row.shop) ? row.shop[0] : row.shop) as { display_name?: string } | null;
    return { ...toJob(row, locale), shop: shop?.display_name ?? "" };
  });
  const total = jobs.reduce((s, j) => s + (j.approvedPriceOre ?? j.quotedPriceOre ?? 0), 0);
  const pct = order.discount_percent_bp ? order.discount_percent_bp / 100 : 0;
  return (
    <>
      {sp.partial ? <p role="alert" className="rounded-card bg-danger-soft p-4 font-semibold text-danger">{t("partial")}</p> : null}
      <div className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-6">
        <p className="text-sm text-muted">{t("orderNumber")}</p>
        <h1 className="page-title">{order.order_number}</h1>
        <p className="mt-2">{t("thanks")}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {jobs.map((j) => (
          <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border p-4">
            <div>
              <p className="font-semibold">{[j.brand, j.deviceModel].filter(Boolean).join(" ") || j.category} · {j.category}</p>
              <p className="text-sm text-muted">{j.shop} · {j.reference}</p>
              <StatusBadge status={j.status} label={tj(`status.${j.status}`)} />
            </div>
            <Link href={{ pathname: "/booking", query: { id: j.id } }} className="min-h-11 font-semibold text-primary underline">{t("track")}</Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1 rounded-card border border-border p-4">
        <p className="flex justify-between font-bold"><span>{t("total")}</span><span>{formatKr(total, locale)}</span></p>
        {pct ? <p className="text-sm">{t("discountApplied", { code: order.discount_code ?? "", pct })}</p> : null}
        <p className="text-sm text-muted">{t("payAtShopNote")}</p>
      </div>
      <p><Link href="/bookings" className="font-semibold text-primary underline">{t("allBookings")}</Link></p>
    </>
  );
}
