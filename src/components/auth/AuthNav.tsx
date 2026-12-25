import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { isSignedIn } from "@/lib/auth/user";
import Icon from "@/components/site/Icon";

const linkClass =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded-full px-2 text-sm font-semibold text-ink hover:bg-card sm:px-3 xl:text-base";

/** Header link: "Log in" for visitors, "My account" when signed in. */
export default async function AuthNav({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Auth" });
  const signedIn = await isSignedIn().catch(() => false);
  return signedIn ? (
    <Link href="/account" className={linkClass}>
      <Icon name="user" className="h-5 w-5 shrink-0" />
      <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("nav.account")}</span>
    </Link>
  ) : (
    <Link href="/login" className={linkClass}>
      <Icon name="user" className="h-5 w-5 shrink-0" />
      <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("nav.login")}</span>
    </Link>
  );
}
