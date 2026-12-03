import { AuthCard } from "@/components/auth/FormParts";
import { SignupForm } from "@/components/auth/AuthForms";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";

export function generateMetadata({ params }: PageProps<"/[locale]/signup">) {
  return authPageMetadata(params, "signup");
}

export default async function SignupPage({
  params,
}: PageProps<"/[locale]/signup">) {
  const { t } = await initAuthPage(params);
  return (
    <AuthCard title={t("signup.title")} intro={t("signup.intro")}>
      <SignupForm />
    </AuthCard>
  );
}
