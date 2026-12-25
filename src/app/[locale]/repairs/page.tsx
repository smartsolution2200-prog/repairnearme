import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getMainCategories } from "@/lib/catalogue";
import { toneFor } from "@/lib/category-colors";
import Icon, { iconName } from "@/components/site/Icon";
import { RepairHow } from "@/components/site/RepairPageParts";

export async function generateMetadata({ params }: PageProps<"/[locale]/repairs">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Repairs" });
  return { title: t("title"), description: t("intro") };
}

/** Every main category with its repairs. */
export default async function RepairsPage({ params }: PageProps<"/[locale]/repairs">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const [t, mains] = await Promise.all([getTranslations({ locale, namespace: "Repairs" }), getMainCategories(locale)]);
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-12 px-4 py-10 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-3">
        <h1 className="page-title">{t("title")}</h1>
        <p className="max-w-2xl text-lg text-muted">{t("intro")}</p>
        <Link href="/tasks" className="btn-primary self-start">{t("post")}</Link>
      </header>
      {mains?.length ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {mains.map((m) => (
            <li key={m.slug} className="surface flex flex-col gap-3">
              <h2 className="flex items-center gap-3 text-lg font-semibold">
                <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${toneFor(m.slug).soft} ${toneFor(m.slug).icon}`}>
                  <Icon name={iconName(m.icon)} className="h-6 w-6" />
                </span>
                <Link href={`/repairs/${m.slug}`} className="text-ink hover:text-primary hover:underline">{m.name}</Link>
              </h2>
              <ul className="flex flex-wrap gap-x-4">
                {m.subs.map((c) => (
                  <li key={c.slug}><Link href={`/repairs/${m.slug}/${c.slug}`} className="inline-flex min-h-9 items-center text-sm text-muted hover:text-primary hover:underline">{c.name}</Link></li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : <p className="alert-warning">{t("unavailable")}</p>}
      <RepairHow locale={locale} name={t("everyTrade")} />
    </div>
  );
}
