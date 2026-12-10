import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { Link } from "@/i18n/navigation";
import { JOB_SELECT, toJob } from "@/lib/jobs/load";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/delivery">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminDelivery" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[locale]/admin/delivery">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminDelivery">
      <Body locale={locale} />
    </AdminShell>
  );
}

const OPEN = "(requested,accepted,technician_on_the_way,device_received,in_repair,repair_completed,ready_for_collection,out_for_delivery)";

async function Body({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "AdminDelivery" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const supabase = await createClient();
  const { data } = await supabase.from("repair_jobs").select(`${JOB_SELECT}, shop:partners(display_name)`)
    .in("service_type", ["pickup", "home_visit"]).filter("status", "in", OPEN).order("preferred_time", { ascending: true, nullsFirst: false }).limit(300);
  const jobs = (data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    const shop = (Array.isArray(row.shop) ? row.shop[0] : row.shop) as { display_name?: string } | null;
    return { ...toJob(row, locale), shop: shop?.display_name ?? "" };
  });
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  return jobs.length ? (
    <ul className="flex flex-col gap-3">
      {jobs.map((j) => {
        const addr = [j.street, j.postcode, j.city].filter(Boolean).join(", ");
        return (
          <li key={j.id} className="flex flex-col gap-1 rounded-card border border-border p-4 text-sm">
            <p className="font-semibold">{j.reference} · {tj(`serviceTypes.${j.serviceType}`)} · {tj(`status.${j.status}`)}</p>
            <p>{j.shop} · {j.contactName} · <a href={`tel:${j.contactPhone.replace(/[^+\d]/g, "")}`} className="text-primary underline">{j.contactPhone}</a></p>
            {addr ? <p>{addr} · <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`} target="_blank" rel="noopener noreferrer" className="text-primary underline">{t("map")}</a></p> : null}
            {j.preferredTime ? <p>{t("preferred", { when: when.format(new Date(j.preferredTime)) })}</p> : null}
            <p><Link href={{ pathname: "/booking", query: { id: j.id } }} className="font-semibold text-primary underline">{t("open")}</Link></p>
          </li>
        );
      })}
    </ul>
  ) : <p className="text-muted">{t("empty")}</p>;
}
