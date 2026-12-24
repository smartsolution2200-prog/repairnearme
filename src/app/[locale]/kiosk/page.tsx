import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { formatKr } from "@/lib/partners/services";
import { kioskKeyHash, loadKiosk } from "@/lib/kiosk/session";
import { loadKioskContract } from "@/lib/contracts/load";
import { contractStep } from "@/lib/contracts/text";
import ContractCard from "@/components/contracts/ContractCard";
import KioskApp, { KioskSetup } from "@/components/kiosk/KioskApp";
import { AutoRefresh } from "@/components/site/PendingButton";

export const viewport: Viewport = { themeColor: "#2d2a2a" };

export async function generateMetadata({ params }: PageProps<"/[locale]/kiosk">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Kiosk" });
  return {
    title: t("title"), robots: { index: false, follow: false },
    manifest: `/api/kiosk/manifest?l=${locale}`,
    icons: { apple: "/api/kiosk/icon?size=192" },
    appleWebApp: { capable: true, title: "RNM Kiosk" },
  };
}

/** The kiosk's app. data-app hides the site's header, banners and footer (globals.css). */
export default async function KioskPage({ params }: PageProps<"/[locale]/kiosk">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const [t, messages] = await Promise.all([getTranslations({ locale, namespace: "Kiosk" }), getMessages()]);
  return (
    <div data-app="kiosk" className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-4 py-6">
      <NextIntlClientProvider messages={{ Kiosk: messages.Kiosk }}>
        <Suspense fallback={<p className="text-muted">{t("working")}</p>}>
          <Kiosk locale={locale} />
        </Suspense>
      </NextIntlClientProvider>
    </div>
  );
}

async function Kiosk({ locale }: { locale: Locale }) {
  const hash = await kioskKeyHash();
  const [kiosk, contract] = hash ? await Promise.all([loadKiosk(hash), loadKioskContract(hash)]) : [null, null];
  const t = await getTranslations({ locale, namespace: "Kiosk" });
  if (kiosk === "error") return <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-4 text-danger">{t("error")}</p>;
  if (!kiosk) return <KioskSetup />;
  const header = (
    <header>
      <p className="text-sm font-semibold text-muted">RepairNearMe</p>
      <h1 className="page-title">{kiosk.name}</h1>
    </header>
  );
  // A new kiosk signs before it starts.
  if (contract && !contract.ok) {
    return (
      <>
        {header}
        <p className="text-lg">{t("contractFirst")}</p>
        <ContractCard state={contract} locale={locale} />
      </>
    );
  }
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });
  const groups = [
    ["technician", kiosk.items.filter((i) => i.stage === "at_kiosk" && !i.ended)],
    ["customer", kiosk.items.filter((i) => i.stage === "ready" || i.ended)],
  ] as const;
  return (
    <>
      <AutoRefresh seconds={60} />
      {header}
      <KioskApp />
      {groups.map(([key, items]) => (
        <section key={key} aria-labelledby={`kiosk-${key}`} className="surface flex flex-col gap-3">
          <h2 id={`kiosk-${key}`} className="text-lg font-semibold">{t(`list.${key}`, { count: items.length })}</h2>
          {items.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {items.map((i) => (
                <li key={i.reference} className="py-2">
                  <p className="font-semibold">{i.reference} · {i.customer}</p>
                  <p className="text-sm text-muted">
                    {i.device}{i.ended ? ` · ${t("list.ended")}` : key === "technician" && i.due_at ? ` · ${t("list.due", { date: date.format(new Date(i.due_at)) })}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">{t("list.empty")}</p>}
        </section>
      ))}
      <section aria-labelledby="kiosk-money" className="surface flex flex-col gap-1">
        <h2 id="kiosk-money" className="text-lg font-semibold">{t("money.heading")}</h2>
        <p>{t("money.month", { count: kiosk.month_count, amount: formatKr(kiosk.month_ore, locale) })}</p>
        <p>{t("money.unpaid", { amount: formatKr(kiosk.unpaid_ore, locale) })}</p>
      </section>
      {contract && (contract.signatures.length || contractStep(contract) === "sign") ? <ContractCard state={contract} locale={locale} /> : null}
      <p className="text-sm text-muted">{t("install")}</p>
    </>
  );
}
