import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getMainCategories } from "@/lib/catalogue";
import { toneFor } from "@/lib/category-colors";
import Icon, { iconName } from "@/components/site/Icon";
import { Crumbs, RepairActions, RepairHow } from "@/components/site/RepairPageParts";

type Props = PageProps<"/[locale]/repairs/[main]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, main: slug } = await params;
  const locale = toLocale(raw);
  const t = await getTranslations({ locale, namespace: "Repairs" });
  const main = (await getMainCategories(locale))?.find((m) => m.slug === slug);
  return main ? { title: t("mainTitle", { name: main.name }), description: t("mainDescription", { name: main.name, description: main.description }) } : { title: t("title") };
}

// The categories live in the database; one placeholder lets the page shell be built.
export function generateStaticParams() {
  return [{ main: "-" }];
}

export default function MainCategoryPage({ params }: Props) {
  // The category comes from the address and the database, so the page streams in.
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={<div className="h-96 rounded-card bg-card" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

async function Content({ params }: { params: Props["params"] }) {
  const { locale: raw, main: slug } = await params;
  const locale = toLocale(raw);
  setRequestLocale(locale);
  const [t, mains] = await Promise.all([getTranslations({ locale, namespace: "Repairs" }), getMainCategories(locale)]);
  if (!mains) return <p className="alert-warning">{t("unavailable")}</p>;
  const main = mains.find((m) => m.slug === slug);
  if (!main) notFound();
  const tone = toneFor(main.slug);
  return (
    <>
      <Crumbs locale={locale} trail={[{ href: `/repairs/${main.slug}`, name: main.name }]} />
      <header className="flex flex-col gap-4">
        <h1 className="flex items-center gap-4 page-title hyphens-auto break-words">
          <span aria-hidden="true" className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${tone.soft} ${tone.icon}`}>
            <Icon name={iconName(main.icon)} className="h-8 w-8" />
          </span>
          {main.name}
        </h1>
        <p className="max-w-2xl text-lg text-muted">{main.description} {t("mainLead")}</p>
        <RepairActions locale={locale} main={main.slug} />
        {main.formKind === "device" ? <p><Link href="/devices" className="link">{t("devicePrices")}</Link></p> : null}
      </header>
      <section aria-labelledby="repair-list" className="flex flex-col gap-4">
        <h2 id="repair-list" className="section-title">{t("listHeading")}</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {main.subs.map((c) => (
            <li key={c.slug}>
              <Link href={`/repairs/${main.slug}/${c.slug}`} className="flex min-h-14 items-center justify-between gap-3 rounded-card border border-border bg-background px-4 py-3 font-semibold text-ink hover:border-primary hover:text-primary">
                {c.name}<Icon name="arrowRight" className="h-5 w-5 shrink-0 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <RepairHow locale={locale} name={main.name} />
    </>
  );
}
