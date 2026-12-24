import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { getCategories, getDeviceTypes } from "@/lib/catalogue";
import { TECH_STATUSES, type TechStatus } from "@/lib/technicians/validation";
import TechnicianApplicationForm from "@/components/technicians/TechnicianApplicationForm";
import ContractNotice from "@/components/contracts/ContractNotice";
import { FormMessage } from "@/components/auth/FormParts";
import Icon from "@/components/site/Icon";

export async function generateMetadata({ params }: PageProps<"/[locale]/become-technician">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "TechnicianApply" });
  return { title: t("title"), description: t("intro"), alternates: { languages: { da: "/da/become-technician", en: "/en/become-technician" } } };
}

const STEPS = ["apply", "interview", "trial", "approved"] as const;
const CARD = "rounded-card border border-border bg-background p-5 shadow-[0_1px_2px_rgba(45,42,42,0.05)]";

export default async function BecomeTechnicianPage({ params, searchParams }: PageProps<"/[locale]/become-technician">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "TechnicianApply" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="page-title hyphens-auto break-words">{t("title")}</h1>
        <p className="text-lg leading-8 text-muted">{t("intro")}</p>
      </header>
      <section aria-labelledby="checks-heading" className="flex flex-col gap-3">
        <h2 id="checks-heading" className="section-title">{t("checksHeading")}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {(["skills", "experience", "test", "record", "references", "contract"] as const).map((k) => (
            <li key={k} className={`${CARD} flex gap-3`}>
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-card text-ink" aria-hidden="true">
                <Icon name="check" className="h-4 w-4" />
              </span>
              <span className="leading-7">{t(`checks.${k}`)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="steps-heading" className="flex flex-col gap-3">
        <h2 id="steps-heading" className="section-title">{t("stepsHeading")}</h2>
        <ol className="grid gap-3 sm:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s} className={`${CARD} flex flex-col gap-2`}>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink font-bold text-white" aria-hidden="true">{i + 1}</span>
              <span className="font-semibold">{t(`steps.${s}.title`)}</span>
              <span className="text-sm leading-6 text-muted">{t(`steps.${s}.body`)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="apply-heading" className="flex flex-col gap-4">
        <h2 id="apply-heading" className="section-title">{t("applyHeading")}</h2>
        <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
          <Gate locale={locale} searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}

type Mine = { status: TechStatus; created_at: string; file_paths: string[] };

async function Gate({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "TechnicianApply" });
  const sp = await searchParams;
  const me = await getUserAccess();
  if (!me) {
    return (
      <div className={`${CARD} flex flex-col gap-3`}>
        <p>{t("signInFirst")}</p>
        <div className="flex flex-wrap gap-3">
          <Link href={{ pathname: "/login", query: { next: `/${locale}/become-technician` } }} className="btn btn-primary">{t("signIn")}</Link>
          <Link href={{ pathname: "/signup", query: { next: `/${locale}/become-technician` } }} className="btn btn-secondary">{t("signUp")}</Link>
        </div>
      </div>
    );
  }
  const supabase = await createClient();
  const { data } = await supabase.from("technician_applications").select("status, created_at, file_paths").eq("user_id", me.user.id).maybeSingle();
  const mine = data as Mine | null;
  if (mine && TECH_STATUSES.includes(mine.status)) {
    const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium" }).format(new Date(mine.created_at));
    return (
      <div className="flex flex-col gap-4">
        {sp.sent === "1" ? <FormMessage tone="success">{t("sent")}</FormMessage> : null}
        {sp.files === "failed" ? <FormMessage tone="error">{t("filesFailed")}</FormMessage> : null}
        <div className={`${CARD} flex flex-col gap-2`}>
          <p className="text-sm text-muted">{t("yourApplication", { date })}</p>
          <p className="text-lg font-semibold">{t(`status.${mine.status}`)}</p>
          {mine.status === "approved" ? (
            <p><span className="inline-flex items-center gap-2 rounded-full bg-ink px-3 py-1 text-sm font-semibold text-white">
              <Icon name="shield" className="h-4 w-4" />{t("badge")}</span></p>
          ) : null}
          <p className="leading-7 text-muted">{t(`statusHelp.${mine.status}`)}</p>
        </div>
        <ContractNotice locale={locale} />
      </div>
    );
  }
  const [devices, repairs] = await Promise.all([getDeviceTypes(locale), getCategories(locale)]);
  if (!devices?.length || !repairs?.length) return <p role="alert" className="text-danger">{t("errors.generic")}</p>;
  return <TechnicianApplicationForm deviceTypes={devices} repairTypes={repairs} email={me.user.email ?? ""} />;
}
