import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { pageAddress } from "@/lib/seo";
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
  | "faq"
  | "about"
  | "app"
  | "photoCredits";

const INFO_PATH: Record<InfoKey, string> = {
  howItWorks: "/how-it-works", business: "/business", becomePartner: "/become-partner", track: "/track",
  privacy: "/privacy", cookies: "/cookies", terms: "/terms", faq: "/faq", about: "/about", app: "/app",
  photoCredits: "/photo-credits",
};

const CTA_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";

/** later: a feature that is not built yet; hidden unless SITE.publicDisplay.showComingLater. */
type Section = { heading: string; body: string[]; later?: boolean };

export async function infoPageMetadata(
  params: Promise<{ locale: string }>,
  key: InfoKey,
): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: `Pages.${key}` });
  return { title: t("title"), description: t("intro"), ...pageAddress(locale, INFO_PATH[key]) };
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
  ctaHref?: "/partner/apply" | "/bookings" | "/company";
  children?: React.ReactNode;
}) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: `Pages.${pageKey}` });
  const sections = ((t.has("sections") ? t.raw("sections") : []) as Section[])
    .filter((s) => !s.later || SITE.publicDisplay.showComingLater);
  const email = SITE.contactEmail;

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
        <p className="text-lg leading-8 text-muted">{t("intro", { email })}</p>
        {t.has("notice") ? (
          <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4 text-sm font-semibold">
            {t("notice", { email })}
          </p>
        ) : null}
      </header>
      {children}
      {sections.map((s) => (
        <section key={s.heading} className="flex flex-col gap-3">
          <h2 className="section-title">{s.heading}</h2>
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
        <Link href="/" className="underline hover:text-foreground">
          {t.has("back") ? t("back") : "RepairNearMe"}
        </Link>
      </p>
    </article>
  );
}
