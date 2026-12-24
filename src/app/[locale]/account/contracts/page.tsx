import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { loadMyContracts } from "@/lib/contracts/load";
import ContractCard from "@/components/contracts/ContractCard";

export async function generateMetadata({ params }: PageProps<"/[locale]/account/contracts">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Contracts" });
  return { title: t("title"), robots: { index: false } };
}

export default async function ContractsPage({ params }: PageProps<"/[locale]/account/contracts">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Contracts" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <p><Link href="/partner" className="text-sm font-semibold text-primary underline">{t("back")}</Link></p>
      <header className="flex flex-col gap-2">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-muted">{t("intro")}</p>
      </header>
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Mine locale={locale} />
      </Suspense>
    </div>
  );
}

async function Mine({ locale }: { locale: Locale }) {
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/account/contracts` } }, locale });
  const t = await getTranslations({ locale, namespace: "Contracts" });
  const states = await loadMyContracts();
  if (!states) return <p role="alert" className="alert-warning">{t("errors.load")}</p>;
  if (!states.length) return <p className="text-muted">{t("none")}</p>;
  return <>{states.map((s) => <ContractCard key={s.subject_id} state={s} locale={locale} />)}</>;
}
