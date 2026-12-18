import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { getBrands, getCategories, getOffers, getPartnerProfile, getPriceList } from "@/lib/catalogue";
import { formatKr } from "@/lib/partners/services";
import type { ServiceType } from "@/lib/jobs/status";
import { createClient } from "@/lib/supabase/server";
import { loadShopKiosks } from "@/lib/kiosk/load";
import AgreementWith from "@/components/contracts/AgreementWith";
import BookingForm from "@/components/jobs/BookingForm";
import { toSavedAddress } from "@/lib/addresses/validation";
import { companyDevices, myCompanies } from "@/lib/business/load";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Slug = { slug: string } | { slug: string }[] | null;
type RebookRow = {
  device_model: string | null;
  service_type: ServiceType;
  street: string | null;
  postcode: string | null;
  city: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  category: Slug;
  brand: Slug;
};
const slugOf = (v: Slug | undefined) => (Array.isArray(v) ? v[0]?.slug : v?.slug) ?? undefined;

export async function generateMetadata({ params }: PageProps<"/[locale]/book">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Booking" });
  return { title: t("title"), robots: { index: false } };
}

export default async function BookPage({ params, searchParams }: PageProps<"/[locale]/book">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Booking" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Book locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** The current time in Copenhagen as a datetime-local value. */
function copenhagenNow(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Copenhagen", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date());
  const g = (k: string) => parts.find((p) => p.type === k)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

async function Book({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const partnerId = typeof sp.partner === "string" ? sp.partner.toLowerCase() : "";
  const category = typeof sp.category === "string" ? sp.category : typeof sp.repair === "string" ? sp.repair : "";
  const pickedModel = typeof sp.model === "string" ? sp.model.slice(0, 80) : "";
  const pickedVariant = typeof sp.variant === "string" ? sp.variant.slice(0, 60) : "";
  const againId = typeof sp.again === "string" && UUID.test(sp.again.toLowerCase()) ? sp.again.toLowerCase() : null;
  if (!UUID.test(partnerId)) notFound();
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: {
        pathname: "/login",
        query: {
          next: `/${locale}/book?${new URLSearchParams({ partner: partnerId, ...(category ? { repair: category } : {}), ...(pickedModel ? { model: pickedModel, variant: pickedVariant } : {}), ...(againId ? { again: againId } : {}) })}`,
        },
      },
      locale,
    });
  }
  const t = await getTranslations({ locale, namespace: "Booking" });
  const supabase = await createClient();
  const [profile, offers, categories, brands, priceList, me, again, saved, companies, online, kiosks] = await Promise.all([
    getPartnerProfile(partnerId),
    getOffers([partnerId]),
    getCategories(locale),
    getBrands(locale),
    getPriceList(partnerId, locale),
    supabase.from("profiles").select("phone").eq("id", result.user.id).maybeSingle(),
    // A rebooking: the customer's own earlier booking with this shop (RLS limits it to the customer).
    againId
      ? supabase
          .from("repair_jobs")
          .select("device_model, service_type, street, postcode, city, contact_name, contact_phone, category:service_categories(slug), brand:brands(slug)")
          .eq("id", againId)
          .eq("customer_id", result.user.id)
          .eq("partner_id", partnerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("addresses")
      .select("id, label, street, postcode, city, is_default")
      .eq("user_id", result.user.id)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    myCompanies(result.user.id),
    supabase.rpc("shop_takes_online_payment", { p_partner_id: partnerId }),
    loadShopKiosks(partnerId),
  ]);
  if (saved.error) console.error("saved addresses load failed", saved.error.code);
  const devices = companies?.length ? await companyDevices(companies.map((c) => c.id), true) : [];
  const savedAddresses = (saved.data ?? []).map((r) => toSavedAddress(r as Record<string, unknown>));
  const home = savedAddresses.find((a) => a.isDefault);
  if (again.error) console.error("rebook load failed", again.error.code);
  const prev = again.data as RebookRow | null;
  if (profile === "missing") notFound();
  const back = (
    <p>
      <Link href={{ pathname: "/repair-shop", query: { id: partnerId } }} className="text-sm font-semibold text-primary underline">
        {t("back")}
      </Link>
    </p>
  );
  if (!profile || !offers || !categories || !brands) {
    return (
      <>
        {back}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">{t("unavailable")}</p>
      </>
    );
  }
  const offer = offers.get(partnerId);
  const shopCategories = categories
    .filter((c) => offer?.categories.includes(c.slug))
    .map((c) => ({ ...c, price: offer?.prices[c.slug] != null ? t("from", { price: formatKr(offer.prices[c.slug], locale) }) : undefined }));
  const shopBrands = brands.filter((b) => offer?.brands.includes(b.slug));
  // The shop's models with their prices, for picking an exact price.
  const models: { slug: string; name: string; brand: string; prices: { category: string; variant: string; price: string }[] }[] = [];
  for (const r of priceList ?? []) {
    let m = models.at(-1);
    if (!m || m.slug !== r.model) models.push((m = { slug: r.model, name: r.modelName, brand: r.brand, prices: [] }));
    m.prices.push({ category: r.category, variant: r.variant, price: formatKr(r.priceOre, locale) });
  }
  const initialModel = models.find((m) => m.slug === pickedModel);
  const serviceTypes: ServiceType[] = [
    ...(profile.offersDropoff ? (["dropoff"] as const) : []),
    ...(profile.offersPickup ? (["pickup"] as const) : []),
    ...(profile.offersHomeVisit ? (["home_visit"] as const) : []),
  ];

  return (
    <>
      {back}
      <header className="flex flex-col gap-2">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-muted">{t("withShop", { name: profile.name })}</p>
        {prev ? <p className="text-sm">{t("rebookNote")}</p> : null}
      </header>
      {shopCategories.length && serviceTypes.length ? (
        <>
          <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4 text-sm">{t("noPasswords")}</p>
          <BookingForm
            partnerId={partnerId}
            agreement={<AgreementWith partnerId={partnerId} shop={profile.name} locale={locale} />}
            categories={shopCategories}
            brands={shopBrands}
            models={models}
            serviceTypes={serviceTypes}
            initial={{
              category: [category, slugOf(prev?.category)].find((c) => c && shopCategories.some((x) => x.slug === c)) ?? shopCategories[0].slug,
              model: initialModel?.name ?? "",
              variant: initialModel ? pickedVariant : "",
              contactName: prev?.contact_name ?? result.user.fullName ?? "",
              contactPhone: prev?.contact_phone ?? (me.data?.phone as string | null) ?? "",
              // The default saved address, unless a rebooking brings its own address.
              ...(home ? { street: home.street, postcode: home.postcode, city: home.city } : {}),
              ...(prev
                ? {
                    brand: shopBrands.some((b) => b.slug === slugOf(prev.brand)) ? slugOf(prev.brand) : undefined,
                    deviceModel: prev.device_model ?? undefined,
                    serviceType: serviceTypes.includes(prev.service_type) ? prev.service_type : undefined,
                    ...(prev.street ? { street: prev.street, postcode: prev.postcode ?? "", city: prev.city ?? "" } : {}),
                  }
                : {}),
            }}
            minTime={copenhagenNow()}
            hours={profile.hours}
            savedAddresses={savedAddresses}
            payOnline={online.data === true}
            // A kiosk takes no payment, so it needs a shop that can be paid online.
            kiosks={online.data === true ? kiosks : []}
            companies={(companies ?? []).map((c) => ({ id: c.id, name: c.name }))}
            devices={(devices ?? []).map((d) => ({ id: d.id, businessId: d.businessId, label: d.label, brand: d.brand, deviceModel: d.deviceModel }))}
          />
        </>
      ) : (
        <p className="rounded-card border border-border p-4">{t("notBookable")}</p>
      )}
    </>
  );
}
