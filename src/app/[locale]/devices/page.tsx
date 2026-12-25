import { Suspense } from "react";
import { toneFor } from "@/lib/category-colors";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { getModelImages } from "@/lib/catalogue";
import { DeviceCards, getDeviceGroups } from "@/components/site/DeviceCards";
import Icon from "@/components/site/Icon";

// Choose your device, then your model: each model opens the shop search
// for that model (prices from the shops' own price lists).

export async function generateMetadata({ params }: PageProps<"/[locale]/devices">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Devices" });
  return { title: t("title"), description: t("intro"), ...pageAddress(locale, "/devices") };
}

export default async function DevicesPage({ params, searchParams }: PageProps<"/[locale]/devices">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Devices" });
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Content locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).group;
  const key = typeof raw === "string" ? raw : null;
  const [t, groups, images] = await Promise.all([
    getTranslations({ locale, namespace: "Devices" }),
    getDeviceGroups(locale),
    getModelImages(),
  ]);
  const group = key ? groups.find((g) => g.key === key) : undefined;

  if (!group) {
    return (
      <>
        <header className="flex flex-col gap-2">
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="page-title">{t("title")}</h1>
          <p className="max-w-2xl text-lg text-muted">{key ? t("notFound") : t("intro")}</p>
        </header>
        {groups.length ? <DeviceCards groups={groups} locale={locale} /> : <p className="alert-info">{t("empty")}</p>}
        <OtherDevice locale={locale} />
      </>
    );
  }

  // Models by series ("iPhone 16", "iPad Air", ...), catalogue order kept.
  const series = new Map<string, typeof group.models>();
  for (const m of group.models) {
    const s = m.series ?? t("otherSeries");
    series.set(s, [...(series.get(s) ?? []), m]);
  }
  return (
    <>
      <nav aria-label={t("breadcrumb")} className="text-sm">
        <Link href="/devices" className="link">{t("back")}</Link>
      </nav>
      <header className="flex flex-col gap-2">
        <p className="eyebrow">{t("count", { count: group.models.length })}</p>
        <h1 className="page-title">{t("groupTitle", { device: group.label })}</h1>
        <p className="max-w-2xl text-lg text-muted">{t("groupIntro")}</p>
      </header>
      {[...series].map(([name, models]) => (
        <section key={name} aria-labelledby={`series-${slug(name)}`} className="flex flex-col gap-3">
          <h2 id={`series-${slug(name)}`} className="text-xl font-bold">{name}</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {models.map((m) => {
              const img = images.get(`${m.brand}/${m.slug}`);
              return (
                <li key={m.id}>
                  <Link
                    href={{ pathname: "/find-repair", query: { device: m.name } }}
                    className="group flex h-full flex-col items-center gap-2 rounded-card border border-border bg-background p-3 text-center text-sm font-semibold text-ink transition hover:-translate-y-0.5 hover:border-primary hover:shadow-lg"
                  >
                    <span className="flex h-28 w-full items-center justify-center rounded-xl bg-white">
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img} alt="" width={96} height={96} loading="lazy" className="h-24 w-24 object-contain" />
                      ) : (
                        <Icon name="phone" className={`h-10 w-10 ${toneFor(group.key).icon}`} />
                      )}
                    </span>
                    <span className="group-hover:text-primary">{m.name}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <OtherDevice locale={locale} />
    </>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

async function OtherDevice({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Devices" });
  return (
    <div className="surface-muted flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted">{t("otherBody")}</p>
      <Link href="/find-repair" className="btn-outline shrink-0">{t("otherCta")}</Link>
    </div>
  );
}
