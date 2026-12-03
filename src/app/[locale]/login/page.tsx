import { Suspense } from "react";
import { AuthCard } from "@/components/auth/FormParts";
import { LoginForm } from "@/components/auth/AuthForms";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";

export function generateMetadata({ params }: PageProps<"/[locale]/login">) {
  return authPageMetadata(params, "login");
}

export default async function LoginPage({
  params,
}: PageProps<"/[locale]/login">) {
  const { t } = await initAuthPage(params);
  return (
    <AuthCard title={t("login.title")} intro={t("login.intro")}>
      {/* LoginForm reads ?next= and ?error= from the URL. */}
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}
