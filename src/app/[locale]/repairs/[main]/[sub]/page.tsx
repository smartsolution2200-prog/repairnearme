import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { getMainCategories } from "@/lib/catalogue";
import { Crumbs, RepairActions, RepairHow } from "@/components/site/RepairPageParts";

type Props = PageProps<"/[locale]/repairs/[main]/[sub]">;

async function find(params: Props["params"]) {
  const { locale: raw, main: mainSlug, sub: subSlug } = await params;
  const locale = toLocale(raw);
  const mains = await getMainCategories(locale);
  const main = mains?.find((m) => m.slug === mainSlug);
  return { locale, loaded: mains !== null, main, sub: main?.subs.find((c) => c.slug === subSlug) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, main, sub } = await find(params);
  const t = await getTranslations({ locale, namespace: "Repairs" });
  return main && sub ? { title: t("subTitle", { name: sub.name }), description: t("subDescription", { name: sub.name, main: main.name }), ...pageAddress(locale, `/repairs/${main.slug}/${sub.slug}`) } : { title: t("title"), robots: { index: false } };
}

// The categories live in the database; one placeholder lets the page shell be built.
export function generateStaticParams() {
  return [{ main: "-", sub: "-" }];
}

export default function SubCategoryPage({ params }: Props) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={<div className="h-96 rounded-card bg-card" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

async function Content({ params }: { params: Props["params"] }) {
  const { locale, loaded, main, sub } = await find(params);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Repairs" });
  if (!loaded) return <p className="alert-warning">{t("unavailable")}</p>;
  if (!main || !sub) notFound();
  const tt = await getTranslations({ locale, namespace: "Tasks" });
  const more = main.subs.filter((c) => c.slug !== sub.slug);
  return (
    <>
      <Crumbs locale={locale} trail={[{ href: `/repairs/${main.slug}`, name: main.name }, { href: `/repairs/${main.slug}/${sub.slug}`, name: sub.name }]} />
      <header className="flex flex-col gap-4">
        <h1 className="page-title hyphens-auto break-words">{t("subTitle", { name: sub.name })}</h1>
        <p className="max-w-2xl text-lg text-muted">{t("subLead")}</p>
        <RepairActions locale={locale} main={main.slug} category={sub.slug} />
        {sub.authorisation ? <p className="alert-info">{t("authorisation", { kind: tt(`authorisation.${sub.authorisation as "el"}`) })}</p> : null}
      </header>
      <RepairHow locale={locale} name={main.name} />
      <section aria-labelledby="repair-more" className="flex flex-col gap-3">
        <h2 id="repair-more" className="text-xl font-semibold">{t("more", { name: main.name })}</h2>
        <ul className="flex flex-wrap gap-2">
          {more.map((c) => (
            <li key={c.slug}>
              <Link href={`/repairs/${main.slug}/${c.slug}`} className="inline-flex min-h-10 items-center rounded-full border border-border bg-background px-4 text-sm font-medium text-ink hover:border-primary hover:text-primary">{c.name}</Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
