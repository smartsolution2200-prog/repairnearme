import { getTranslations } from "next-intl/server";
import { logOut } from "@/lib/auth/actions";
import type { Locale } from "@/i18n/routing";

// A plain form, so logging out also works without JavaScript.
export default async function LogoutButton({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "Auth" });
  return (
    <form action={logOut}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className={className}>
        {t("logout")}
      </button>
    </form>
  );
}
