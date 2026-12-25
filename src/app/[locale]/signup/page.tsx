import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/FormParts";
import { SignupForm } from "@/components/auth/AuthForms";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";
import { Link } from "@/i18n/navigation";
import Icon from "@/components/site/Icon";

export function generateMetadata({ params }: PageProps<"/[locale]/signup">) {
  return authPageMetadata(params, "signup");
}

export default async function SignupPage({
  params,
}: PageProps<"/[locale]/signup">) {
  const { locale, t } = await initAuthPage(params);
  const tc = await getTranslations({ locale, namespace: "Auth.signup.choice" });
  return (
    <AuthCard title={t("signup.title")} intro={t("signup.intro")}>
      {/* Private or business: everyone starts with a personal account; a business is set up after. */}
      <nav aria-label={tc("label")} className="mb-5 grid grid-cols-2 gap-2">
        <span aria-current="page" className="flex flex-col gap-0.5 rounded-xl border-2 border-primary bg-secondary-soft p-3">
          <span className="flex items-center gap-2 font-semibold text-ink"><Icon name="user" className="h-5 w-5 text-secondary" />{tc("private")}</span>
          <span className="text-xs text-muted">{tc("privateText")}</span>
        </span>
        <Link href="/business" className="flex flex-col gap-0.5 rounded-xl border-2 border-border bg-background p-3 hover:border-primary">
          <span className="flex items-center gap-2 font-semibold text-ink"><Icon name="building" className="h-5 w-5 text-accent" />{tc("business")}</span>
          <span className="text-xs text-muted">{tc("businessText")}</span>
        </Link>
      </nav>
      {/* SignupForm reads ?next= from the URL. */}
      <Suspense>
        <SignupForm />
      </Suspense>
    </AuthCard>
  );
}
