import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { structuredData } from "@/lib/seo";
import { siteBaseUrl } from "@/lib/site";
import type { Locale } from "@/i18n/routing";

/** The trail above a category page: All repairs / Plumbing / Blocked drain. */
export async function Crumbs({ locale, trail }: { locale: Locale; trail: { href: string; name: string }[] }) {
  const t = await getTranslations({ locale, namespace: "Repairs" });
  const steps = [{ href: "/repairs", name: t("all") }, ...trail];
  const list = steps.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: `${siteBaseUrl()}/${locale}${c.href}` }));
  return (
    <nav aria-label={t("trail")}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData({ "@type": "BreadcrumbList", itemListElement: list }) }} />
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {steps.map((c, i, all) => (
          <li key={c.href} className="flex items-center gap-2">
            {i === all.length - 1 ? <span aria-current="page" className="text-muted">{c.name}</span> : <><Link href={c.href} className="link">{c.name}</Link><span aria-hidden="true">/</span></>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The two ways to get a repair done, for one repair or a whole main category. */
export async function RepairActions({ locale, main, category }: { locale: Locale; main: string; category?: string }) {
  const t = await getTranslations({ locale, namespace: "Repairs" });
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <Link href={{ pathname: "/tasks", query: category ? { category } : { main } }} className="btn-primary min-h-13 px-5 text-base">{t("post")}</Link>
      <Link href={{ pathname: "/find-repair", query: { category: category ?? main } }} className="btn-outline min-h-13 px-5 text-base">{t("find")}</Link>
    </div>
  );
}

/** How a request works, and the invitation to professionals in the trade. */
export async function RepairHow({ locale, name }: { locale: Locale; name: string }) {
  const t = await getTranslations({ locale, namespace: "Repairs" });
  return (
    <>
      <section aria-labelledby="repair-how" className="flex flex-col gap-4">
        <h2 id="repair-how" className="section-title">{t("how.heading")}</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {(["post", "offers", "pick"] as const).map((s, i) => (
            <li key={s} className="surface flex flex-col gap-2">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-ink font-bold text-white">{i + 1}</span>
              <h3 className="font-semibold text-ink">{t(`how.${s}.title`)}</h3>
              <p className="text-sm leading-6 text-muted">{t(`how.${s}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="repair-join" className="flex flex-col gap-3 rounded-card bg-ink p-8 text-white">
        <h2 id="repair-join" className="text-2xl font-bold tracking-tight">{t("join.heading", { name })}</h2>
        <p className="max-w-2xl text-white/85">{t("join.body")}</p>
        <Link href="/become-partner" className="btn self-start bg-primary text-white hover:bg-primary-hover">{t("join.cta")}</Link>
      </section>
    </>
  );
}
