import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { getBrands, getMainCategories } from "@/lib/catalogue";
import { oreToInput } from "@/lib/partners/services";
import { FormMessage } from "@/components/auth/FormParts";
import { AUTHORISATION_BADGE, AUTHORISATIONS, type AuthorisationRow } from "@/lib/partners/authorisations";
import { saveAuthorisations } from "@/lib/partners/authorisation-actions";
import ServicesForm from "@/components/partners/ServicesForm";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/partner/services">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.services" });
  return { title: t("title"), robots: { index: false } };
}

export default async function ServicesPage({
  params,
  searchParams,
}: PageProps<"/[locale]/partner/services">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.services" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Services locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Services({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).id;
  const partnerId = typeof raw === "string" ? raw : "";
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/partner/services?id=${partnerId}` } },
      locale,
    });
  }
  const membership = UUID.test(partnerId)
    ? result.access.partners.find((p) => p.partnerId === partnerId)
    : undefined;
  if (!membership) notFound();
  const canEdit = membership.role === "owner" || membership.role === "manager";

  const t = await getTranslations({ locale, namespace: "Partners.services" });
  const tm = await getTranslations({ locale, namespace: "Partners.modelPrices" });
  const supabase = await createClient();
  const [groups, brands, services, partnerBrands, numbers] = await Promise.all([
    getMainCategories(locale),
    getBrands(locale),
    supabase
      .from("partner_services")
      .select("active, price_from_ore, category:service_categories(slug)")
      .eq("partner_id", partnerId),
    supabase.from("partner_brands").select("brand:brands(slug)").eq("partner_id", partnerId),
    supabase.from("partner_authorisations").select("partner_id, kind, number, status").eq("partner_id", partnerId),
  ]);
  const auth = (await searchParams).auth;

  const header = (
    <header className="flex flex-col gap-2">
      <p>
        <Link href="/partner" className="text-sm font-semibold text-primary underline">
          {t("back")}
        </Link>
      </p>
      <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
      <p className="text-muted">{membership.displayName}</p>
      <p>
        <Link
          href={{ pathname: "/partner/model-prices", query: { id: partnerId } }}
          className="inline-flex min-h-11 items-center font-semibold text-primary underline"
        >
          {tm("link")}
        </Link>
      </p>
    </header>
  );

  if (!groups || !brands || services.error || partnerBrands.error) {
    console.error("partner services load failed", services.error?.code, partnerBrands.error?.code);
    return (
      <>
        {header}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">
          {t("loadError")}
        </p>
      </>
    );
  }

  // Embedded rows come back as an object (to-one); be lenient about arrays.
  const slugOf = (v: unknown): string | null => {
    const o = (Array.isArray(v) ? v[0] : v) as { slug?: unknown } | null;
    return typeof o?.slug === "string" ? o.slug : null;
  };
  const offered: string[] = [];
  const prices: Record<string, string> = {};
  for (const row of services.data ?? []) {
    const slug = slugOf(row.category);
    if (!slug) continue;
    if (row.active) offered.push(slug);
    prices[slug] = oreToInput(row.price_from_ore as number | null, locale);
  }
  const chosenBrands = (partnerBrands.data ?? []).map((r) => slugOf(r.brand)).filter((s): s is string => !!s);

  return (
    <>
      {header}
      {!canEdit ? <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4">{t("readOnly")}</p> : null}
      {membership.status !== "approved" ? <p className="text-sm text-muted">{t("notPublicYet")}</p> : null}
      <ServicesForm
        partnerId={partnerId}
        canEdit={canEdit}
        groups={groups.map((g) => ({ slug: g.slug, name: g.name, subs: g.subs.map(({ slug, name }) => ({ slug, name })) }))}
        brands={brands}
        offered={offered}
        prices={prices}
        chosenBrands={chosenBrands}
      />
      <Authorisations locale={locale} partnerId={partnerId} canEdit={canEdit} rows={(numbers.data ?? []) as AuthorisationRow[]}
        needed={new Set(groups.flatMap((g) => g.subs).filter((c) => offered.includes(c.slug)).map((c) => c.authorisation))}
        notice={auth === "saved" || auth === "error" ? auth : null} />
    </>
  );
}

/** Authorisation numbers for work that needs one; an admin checks them before offers can be sent. */
async function Authorisations({ locale, partnerId, canEdit, rows, needed, notice }: {
  locale: Locale; partnerId: string; canEdit: boolean; rows: AuthorisationRow[]; needed: Set<string | null>; notice: "saved" | "error" | null;
}) {
  const t = await getTranslations({ locale, namespace: "Partners.authorisations" });
  const tt = await getTranslations({ locale, namespace: "Tasks" });
  return (
    <section id="authorisations" aria-labelledby="authorisations-heading" className="surface flex flex-col gap-4">
      <h2 id="authorisations-heading" className="text-lg font-semibold">{t("heading")}</h2>
      <p className="text-sm text-muted">{t("intro")}</p>
      {notice ? <FormMessage tone={notice === "saved" ? "success" : "error"}>{t(notice)}</FormMessage> : null}
      <form action={saveAuthorisations} className="flex flex-col gap-4">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="partnerId" value={partnerId} />
        <fieldset disabled={!canEdit} className="flex flex-col gap-4">
          {AUTHORISATIONS.map((kind) => {
            const row = rows.find((r) => r.kind === kind);
            return (
              <div key={kind} className="flex flex-col gap-1.5">
                <label htmlFor={`auth-${kind}`} className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {tt(`authorisation.${kind}`)}
                  {row ? <span className={AUTHORISATION_BADGE[row.status]}>{t(`status.${row.status}`)}</span>
                    : needed.has(kind) ? <span className="badge-warning">{t("needed")}</span> : null}
                </label>
                <input id={`auth-${kind}`} name={`auth-${kind}`} maxLength={60} defaultValue={row?.number ?? ""} placeholder={t("placeholder")} className="field" />
              </div>
            );
          })}
        </fieldset>
        {canEdit ? <button type="submit" className="btn-outline self-start">{t("save")}</button> : null}
      </form>
    </section>
  );
}
