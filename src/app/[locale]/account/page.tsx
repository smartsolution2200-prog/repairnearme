import { Suspense } from "react";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";
import { getUserAccess } from "@/lib/auth/access";
import { getTranslations } from "next-intl/server";
import LogoutButton from "@/components/auth/LogoutButton";
import { FormMessage } from "@/components/auth/FormParts";
import AreaLinks from "@/components/auth/AreaLinks";

export function generateMetadata({ params }: PageProps<"/[locale]/account">) {
  return authPageMetadata(params, "account");
}

export default async function AccountPage({
  params,
  searchParams,
}: PageProps<"/[locale]/account">) {
  const { locale, t } = await initAuthPage(params);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">{t("account.title")}</h1>
      {/* The session is read per request, so it streams in behind Suspense. */}
      <Suspense
        fallback={<p className="text-muted">{t("account.loading")}</p>}
      >
        <AccountDetails locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AccountDetails({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: without a valid session the page is never rendered.
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/account` } },
      locale,
    });
  }
  const { user, access } = result;
  const t = await getTranslations({ locale, namespace: "Auth" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const { passwordUpdated } = await searchParams;

  return (
    <div className="flex flex-col gap-6">
      {passwordUpdated === "1" ? (
        <FormMessage tone="success">{t("account.passwordUpdated")}</FormMessage>
      ) : null}
      <section
        aria-labelledby="account-details-heading"
        className="rounded-card border border-border bg-card p-6"
      >
        <h2 id="account-details-heading" className="text-lg font-semibold">
          {t("account.detailsHeading")}
        </h2>
        <dl className="mt-4 grid gap-3 sm:grid-cols-[10rem_1fr]">
          <dt className="font-semibold">{t("fullName")}</dt>
          <dd className="text-muted">{user.fullName ?? t("account.noName")}</dd>
          <dt className="font-semibold">{t("email")}</dt>
          <dd className="break-all text-muted">{user.email}</dd>
        </dl>
      </section>
      <Link
        href="/bookings"
        className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
      >
        {tj("myBookings")}
      </Link>
      <Link href="/addresses" className="self-start font-semibold text-primary underline">
        {tj("addressesLink")}
      </Link>
      <Link href="/support" className="self-start font-semibold text-primary underline">
        {tj("helpLink")}
      </Link>
      <Link href="/company" className="self-start font-semibold text-primary underline">
        {tj("companyLink")}
      </Link>
      <AreaLinks locale={locale} access={access} />
      <p className="text-muted">{t("account.comingSoon")}</p>
      <LogoutButton
        locale={locale}
        className="inline-flex min-h-11 items-center justify-center self-start rounded-full border border-foreground px-6 font-semibold hover:bg-card"
      />
    </div>
  );
}
