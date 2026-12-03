import { AuthCard } from "@/components/auth/FormParts";
import { ResetPasswordForm } from "@/components/auth/AuthForms";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";

// Reached from the password reset email (via /api/auth/confirm, which signs
// the user in). The Server Action re-checks the session before changing
// the password.
export function generateMetadata({
  params,
}: PageProps<"/[locale]/reset-password">) {
  return authPageMetadata(params, "reset");
}

export default async function ResetPasswordPage({
  params,
}: PageProps<"/[locale]/reset-password">) {
  const { t } = await initAuthPage(params);
  return (
    <AuthCard title={t("reset.title")} intro={t("reset.intro")}>
      <ResetPasswordForm />
    </AuthCard>
  );
}
