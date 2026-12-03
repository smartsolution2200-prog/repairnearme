import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { isSignedIn } from "@/lib/auth/user";

const linkClass =
  "inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-primary hover:bg-card";

/** Header link: "Log in" for visitors, "My account" when signed in. */
export default async function AuthNav({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Auth" });
  const signedIn = await isSignedIn().catch(() => false);
  return signedIn ? (
    <Link href="/account" className={linkClass}>
      {t("nav.account")}
    </Link>
  ) : (
    <Link href="/login" className={linkClass}>
      {t("nav.login")}
    </Link>
  );
}
