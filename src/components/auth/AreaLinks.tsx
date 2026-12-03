import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { canAccess, type Access } from "@/lib/auth/roles";

const linkClass =
  "inline-flex min-h-11 items-center rounded-full border border-border px-4 font-semibold text-primary hover:bg-card";

/**
 * Links to the areas this user may open. Shown only when the user has more
 * than the customer area. The pages check access again on the server.
 */
export default async function AreaLinks({
  locale,
  access,
}: {
  locale: Locale;
  access: Access;
}) {
  const showPartner = canAccess(access, "partner");
  const showAdmin = canAccess(access, "admin");
  if (!showPartner && !showAdmin) return null;
  const t = await getTranslations({ locale, namespace: "Areas" });
  return (
    <nav aria-labelledby="area-links-heading">
      <h2 id="area-links-heading" className="text-lg font-semibold">
        {t("areasHeading")}
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {showPartner ? (
          <li>
            <Link href="/partner" className={linkClass}>
              {t("partnerArea")}
            </Link>
          </li>
        ) : null}
        {showAdmin ? (
          <li>
            <Link href="/admin" className={linkClass}>
              {t("adminArea")}
            </Link>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
