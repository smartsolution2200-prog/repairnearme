import { AuthCard } from "@/components/auth/FormParts";
import { ForgotPasswordForm } from "@/components/auth/AuthForms";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";

export function generateMetadata({
  params,
}: PageProps<"/[locale]/forgot-password">) {
  return authPageMetadata(params, "forgot");
}

export default async function ForgotPasswordPage({
  params,
}: PageProps<"/[locale]/forgot-password">) {
  const { t } = await initAuthPage(params);
  return (
    <AuthCard title={t("forgot.title")} intro={t("forgot.intro")}>
      <ForgotPasswordForm />
    </AuthCard>
  );
}
