import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireArea } from "@/lib/auth/access";

type AdminNs = "AdminParts" | "AdminPrices" | "AdminPayments" | "AdminMap" | "AdminTechnicians" | "AdminTechApps" | "AdminNotifications" | "AdminDiscounts" | "AdminSettings" | "AdminContent" | "AdminDelivery" | "AdminReports" | "AdminKiosks" | "AdminContracts";

/** Shared frame for simple admin pages: back link, title, intro; non-admins get a 404. */
export function AdminShell({ locale, ns, children }: { locale: Locale; ns: AdminNs; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={null}>
        <Guarded locale={locale} ns={ns}>{children}</Guarded>
      </Suspense>
    </div>
  );
}

async function Guarded({ locale, ns, children }: { locale: Locale; ns: AdminNs; children: React.ReactNode }) {
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: ns });
  return (
    <>
      <p><Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link></p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {children}
    </>
  );
}
