import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { SITE } from "@/lib/site";

export type InfoKey =
  | "howItWorks"
  | "business"
  | "becomePartner"
  | "track"
  | "privacy"
  | "cookies"
  | "terms"
  | "about"
  | "contact"
  | "faq";

const CTA_CLASS = "btn-primary";

type Section = { heading: string; body: string[] };

export async function infoPageMetadata(
  params: Promise<{ locale: string }>,
  key: InfoKey,
): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: `Pages.${key}` });
  return { title: t("title"), description: t("intro") };
}

/**
 * A plain content page whose text lives in messages under Pages.<key>:
 * title, intro, optional notice, sections[{heading, body[]}], optional cta.
 */
export async function InfoPage({
  params,
  pageKey,
  ctaHref,
  children,
}: {
  params: Promise<{ locale: string }>;
  pageKey: InfoKey;
  /** A page on the site for the call to action; otherwise it opens an email. */
  ctaHref?: "/partner/apply" | "/bookings" | "/company" | "/contact";
  children?: React.ReactNode;
}) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: `Pages.${pageKey}` });
  const sections = (t.has("sections") ? t.raw("sections") : []) as Section[];
  const email = SITE.contactEmail;

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 pb-12 pt-6 sm:px-6 sm:pt-8">
      <header className="flex flex-col gap-3 rounded-[1.75rem] bg-card px-6 py-8 sm:px-10 sm:py-10">
        <p className="eyebrow">RepairNearMe</p>
        <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
        <p className="text-lg leading-8 text-muted">{t("intro")}</p>
        {t.has("notice") ? (
          <p className="rounded-card border border-border bg-background p-4 text-sm font-semibold">
            {t("notice", { email })}
          </p>
        ) : null}
      </header>
      {children}
      {sections.map((s) => (
        <section key={s.heading} className="flex flex-col gap-3">
          <h2 className="text-2xl font-bold tracking-tight">{s.heading}</h2>
          {s.body.map((p) => (
            <p key={p} className="leading-7 text-muted">
              {p.replaceAll("{email}", email)}
            </p>
          ))}
        </section>
      ))}
      {t.has("cta") ? (
        <p>
          {ctaHref ? (
            <Link href={ctaHref} className={CTA_CLASS}>
              {t("cta")}
            </Link>
          ) : (
            <a
              href={`mailto:${email}?subject=${encodeURIComponent(t("ctaSubject"))}`}
              className={CTA_CLASS}
            >
              {t("cta")}
            </a>
          )}
        </p>
      ) : null}
      <p className="text-sm text-muted">
        <Link href="/" className="link">
          {t.has("back") ? t("back") : "RepairNearMe"}
        </Link>
      </p>
    </article>
  );
}
