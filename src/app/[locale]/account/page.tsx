import { Suspense } from "react";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { authPageMetadata, initAuthPage } from "@/lib/auth/page";
import { getUserAccess } from "@/lib/auth/access";
import { getTranslations } from "next-intl/server";
import LogoutButton from "@/components/auth/LogoutButton";
import { FormMessage } from "@/components/auth/FormParts";
import AreaLinks from "@/components/auth/AreaLinks";
import Icon, { type IconName } from "@/components/site/Icon";
import { createClient } from "@/lib/supabase/server";
import { myCompanies } from "@/lib/business/load";
import { isPartsShopPublished } from "@/lib/site-settings";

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
      <h1 className="page-title">{t("account.title")}</h1>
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
  const { passwordUpdated } = await searchParams;
  const supabase = await createClient();
  const [companies, shopOpen, partsOrders, myJobs] = await Promise.all([
    myCompanies(user.id),
    isPartsShopPublished(),
    // RLS: a customer sees only their own parts orders.
    supabase.from("parts_orders").select("id", { count: "exact", head: true }),
    supabase.from("repair_jobs").select("id", { count: "exact", head: true }).eq("customer_id", user.id),
  ]);
  // New customers (no repairs yet, not a shop or admin) get the "how it works" guide first.
  const showWelcome = !myJobs.error && (myJobs.count ?? 0) === 0 && access.partners.length === 0 && !access.platformRoles.some((r) => r !== "customer");
  const welcome = t.raw("account.welcome") as { title: string; intro: string; steps: { title: string; body: string }[]; promisesTitle: string; promises: string[]; start: string; more: string };
  const business = (companies ?? []).length > 0;
  const showParts = shopOpen || (partsOrders.count ?? 0) > 0;

  const tiles: { href: "/bookings" | "/parts/order" | "/addresses" | "/support" | "/company" | "/find-repair"; icon: IconName; key: string; tone: string }[] = [
    { href: "/bookings", icon: "list", key: "bookings", tone: "bg-[#fde8ef] text-[#c40f4f]" },
    ...(showParts ? [{ href: "/parts/order" as const, icon: "cart" as IconName, key: "parts", tone: "bg-[#e2f5fb] text-[#0a6680]" }] : []),
    { href: "/addresses", icon: "pin", key: "addresses", tone: "bg-[#e1f5e9] text-[#0f7040]" },
    { href: "/support", icon: "chat", key: "support", tone: "bg-[#fff3d1] text-[#8a5300]" },
    { href: "/company", icon: "building", key: "company", tone: "bg-[#eee8fd] text-[#5b2fc4]" },
    { href: "/find-repair", icon: "search", key: "newRepair", tone: "bg-[#eeeae6] text-[#4a4343]" },
  ];

  return (
    <div className="flex flex-col gap-6">
      {passwordUpdated === "1" ? (
        <FormMessage tone="success">{t("account.passwordUpdated")}</FormMessage>
      ) : null}
      {showWelcome ? (
        <section aria-labelledby="welcome-heading" className="surface flex flex-col gap-4">
          <h2 id="welcome-heading" className="text-lg font-semibold">{welcome.title}</h2>
          <p className="text-muted">{welcome.intro}</p>
          <ol className="grid gap-3 sm:grid-cols-2">
            {welcome.steps.map((st, i) => (
              <li key={st.title} className="flex gap-3 rounded-card border border-border p-3">
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-white">{i + 1}</span>
                <span className="flex flex-col">
                  <span className="font-semibold">{st.title}</span>
                  <span className="text-sm text-muted">{st.body}</span>
                </span>
              </li>
            ))}
          </ol>
          <h3 className="font-semibold">{welcome.promisesTitle}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {welcome.promises.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <p className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link href="/find-repair" className="btn-primary">{welcome.start}</Link>
            <Link href="/how-it-works" className="link text-sm">{welcome.more}</Link>
          </p>
        </section>
      ) : null}
      <section aria-labelledby="account-details-heading" className="surface flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="account-details-heading" className="text-lg font-semibold">
            {t("account.detailsHeading")}
          </h2>
          <span className={business ? "badge-accent" : "badge-info"}>
            {business ? t("account.typeBusiness") : t("account.typePrivate")}
          </span>
        </div>
        <dl className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <dt className="font-semibold">{t("fullName")}</dt>
          <dd className="text-muted">{user.fullName ?? t("account.noName")}</dd>
          <dt className="font-semibold">{t("email")}</dt>
          <dd className="break-all text-muted">{user.email}</dd>
        </dl>
        <p className="text-sm text-muted">{business ? t("account.businessHelp") : t("account.privateHelp")}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/forgot-password" className="link">{t("account.changePassword")}</Link>
        </p>
      </section>
      <nav aria-labelledby="account-shortcuts-heading">
        <h2 id="account-shortcuts-heading" className="text-lg font-semibold">{t("account.shortcutsHeading")}</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {tiles.map((x) => (
            <li key={x.key}>
              <Link
                href={x.href}
                className="group flex h-full items-center gap-4 rounded-card border border-border bg-background p-4 transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
              >
                <span aria-hidden="true" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${x.tone}`}>
                  <Icon name={x.icon} className="h-6 w-6" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold text-ink group-hover:text-primary">{t(`account.tiles.${x.key}.title` as "account.tiles.bookings.title")}</span>
                  <span className="text-sm text-muted">{t(`account.tiles.${x.key}.text` as "account.tiles.bookings.text")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <AreaLinks locale={locale} access={access} />
      <LogoutButton
        locale={locale}
        className="btn-outline self-start"
      />
    </div>
  );
}
