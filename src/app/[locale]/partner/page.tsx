import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { FormMessage } from "@/components/auth/FormParts";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireArea } from "@/lib/auth/access";
import { areaPageMetadata, initAuthPage } from "@/lib/auth/page";
import { createClient } from "@/lib/supabase/server";
import ContractNotice from "@/components/contracts/ContractNotice";
import { AcceptInvite } from "@/components/partners/TeamForms";
import Icon from "@/components/site/Icon";

export function generateMetadata({ params }: PageProps<"/[locale]/partner">) {
  return areaPageMetadata(params, "partner");
}

export default async function PartnerPage({
  params,
  searchParams,
}: PageProps<"/[locale]/partner">) {
  const { locale } = await initAuthPage(params);
  const t = await getTranslations({ locale, namespace: "Areas" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <h1 className="page-title">{t("partner.title")}</h1>
      <Suspense fallback={<p className="text-muted">{t("partner.loading")}</p>}>
        <PartnerDetails locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PartnerDetails({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: visitors are sent to log in.
  const { access, allowed } = await requireArea("partner", locale);
  const t = await getTranslations({ locale, namespace: "Areas" });
  const ta = await getTranslations({ locale, namespace: "Partners.apply" });
  const ts = await getTranslations({ locale, namespace: "Partners.settings" });
  const tsv = await getTranslations({ locale, namespace: "Partners.services" });
  const tt = await getTranslations({ locale, namespace: "Partners.team" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const tb = await getTranslations({ locale, namespace: "Board" });
  const tc = await getTranslations({ locale, namespace: "CommissionStatements" });
  const tk = await getTranslations({ locale, namespace: "Tasks" });
  const tco = await getTranslations({ locale, namespace: "Contracts" });
  const applied = (await searchParams).applied === "1";
  const hasPending = access.partners.some((p) => p.role === "owner" && p.status === "pending");
  const applyLink = (
    <Link
      href="/partner/apply"
      className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
    >
      {ta("applyLink")}
    </Link>
  );

  const invites = <PendingInvites locale={locale} />;

  if (!allowed) {
    return (
      <div className="flex flex-col gap-6">
        {invites}
        <section
          aria-labelledby="partner-no-access-heading"
          className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-6"
        >
          <h2 id="partner-no-access-heading" className="text-lg font-semibold">
            {t("partner.noAccessTitle")}
          </h2>
          <p className="mt-2 text-muted">{t("partner.noAccessBody")}</p>
          <p className="mt-4">{applyLink}</p>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {applied ? <FormMessage tone="success">{ta("sent")}</FormMessage> : null}
      <ContractNotice locale={locale} />
      {invites}
      <section
        aria-labelledby="partner-businesses-heading"
        className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-6"
      >
        <h2 id="partner-businesses-heading" className="text-lg font-semibold">
          {t("partner.businessesHeading")}
        </h2>
        <ul className="mt-4 flex flex-col gap-4">
          {access.partners.map((p) => (
            <li key={p.partnerId}>
              <p className="font-semibold">{p.displayName}</p>
              <dl className="mt-1 grid gap-1 sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted">{t("partner.yourRole")}</dt>
                <dd>{t(`partner.roles.${p.role}`)}</dd>
                <dt className="text-muted">{t("partner.status")}</dt>
                <dd>{t(`partner.statuses.${p.status}`)}</dd>
              </dl>
              <Link
                href={{ pathname: "/partner/board", query: { id: p.partnerId } }}
                className="mb-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink transition-colors hover:bg-primary px-5 font-bold text-white shadow sm:w-auto sm:inline-flex"
              >
                <Icon name="board" className="h-5 w-5" />
                {tb("board")}
              </Link>
              <Link
                href={{ pathname: "/partner/settings", query: { id: p.partnerId } }}
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
              >
                {ts("link")}
              </Link>
              <Link
                href={{ pathname: "/partner/services", query: { id: p.partnerId } }}
                className="ml-4 mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
              >
                {tsv("link")}
              </Link>
              <Link
                href={{ pathname: "/partner/jobs", query: { id: p.partnerId } }}
                className="ml-4 mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
              >
                {tj("partnerLink")}
              </Link>
              {p.status === "approved" ? (
                <Link
                  href={{ pathname: "/partner/tasks", query: { id: p.partnerId } }}
                  className="ml-4 mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
                >
                  {tk("partnerLink")}
                </Link>
              ) : null}
              {p.role === "technician" ? null : (
                <Link
                  href={{ pathname: "/partner/commission", query: { id: p.partnerId } }}
                  className="ml-4 mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
                >
                  {tc("link")}
                </Link>
              )}
              <Link
                href={{ pathname: "/partner/team", query: { id: p.partnerId } }}
                className="ml-4 mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
              >
                {tt("link")}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {access.partners.some((p) => p.role === "owner") ? (
        <p><Link href="/account/contracts" className="inline-flex min-h-11 items-center font-semibold text-primary underline">{tco("title")}</Link></p>
      ) : null}
      <p className="text-muted">{t("partner.comingSoon")}</p>
      {hasPending ? null : applyLink}
    </div>
  );
}

/** Invites sent to the signed-in user's email, with an Accept button. */
async function PendingInvites({ locale }: { locale: Locale }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_partner_invites");
  if (error) {
    console.error("my partner invites lookup failed", error.code);
    return null;
  }
  const rows = (data ?? []) as { invite_id: string; partner_name: string; role: "manager" | "technician" }[];
  if (!rows.length) return null;
  const t = await getTranslations({ locale, namespace: "Partners.team" });
  return (
    <section aria-labelledby="partner-invites-heading" className="rounded-card border border-primary bg-card p-6">
      <h2 id="partner-invites-heading" className="text-lg font-semibold">
        {t("yourInvitesHeading")}
      </h2>
      <ul className="mt-4 flex flex-col gap-4">
        {rows.map((r) => (
          <li key={r.invite_id} className="flex flex-col gap-2">
            <p>{t("inviteLine", { name: r.partner_name, role: t(`roles.${r.role}`) })}</p>
            <AcceptInvite inviteId={r.invite_id} partnerName={r.partner_name} />
          </li>
        ))}
      </ul>
    </section>
  );
}
