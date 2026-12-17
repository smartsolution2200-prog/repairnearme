import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { InviteForm, MemberControls, RevokeInvite } from "@/components/partners/TeamForms";
import { leavesNoOwner } from "@/lib/partners/team";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";

type Member = {
  member_id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
  role: "owner" | "manager" | "technician";
  active: boolean;
};
type Invite = { id: string; email: string; role: "manager" | "technician"; created_at: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/partner/team">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.team" });
  return { title: t("title"), robots: { index: false } };
}

export default async function TeamPage({ params, searchParams }: PageProps<"/[locale]/partner/team">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.team" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Team locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Team({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).id;
  const partnerId = typeof raw === "string" ? raw : "";
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/partner/team?id=${partnerId}` } },
      locale,
    });
  }
  const membership = UUID.test(partnerId)
    ? result.access.partners.find((p) => p.partnerId === partnerId)
    : undefined;
  if (!membership) notFound();
  const isOwner = membership.role === "owner";

  const t = await getTranslations({ locale, namespace: "Partners.team" });
  const supabase = await createClient();
  const [team, invites] = await Promise.all([
    supabase.rpc("partner_team", { p_partner_id: partnerId }),
    isOwner
      ? supabase
          .from("partner_invites")
          .select("id, email, role, created_at")
          .eq("partner_id", partnerId)
          .is("accepted_at", null)
          .is("revoked_at", null)
          .order("created_at")
      : Promise.resolve({ data: [] as Invite[], error: null }),
  ]);

  const header = (
    <header className="flex flex-col gap-2">
      <p>
        <Link href="/partner" className="text-sm font-semibold text-primary underline">
          {t("back")}
        </Link>
      </p>
      <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
      <p className="text-muted">{membership.displayName}</p>
    </header>
  );

  if (team.error || invites.error) {
    console.error("partner team load failed", team.error?.code, invites.error?.code);
    return (
      <>
        {header}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">
          {t("loadError")}
        </p>
      </>
    );
  }

  const members = (team.data ?? []) as Member[];
  const vettedRes = members.length ? await supabase.rpc("vetted_technicians", { p_users: members.map((m) => m.user_id) }) : { data: [] };
  const vetted = new Set(((vettedRes.data ?? []) as string[]).map(String));
  const open = (invites.data ?? []) as Invite[];
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium" });

  return (
    <>
      {header}
      {!isOwner ? <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4">{t("readOnly")}</p> : null}

      {isOwner ? (
        <section aria-labelledby="invite-heading" className={CARD}>
          <h2 id="invite-heading" className="text-lg font-semibold">
            {t("inviteHeading")}
          </h2>
          <p className="text-sm text-muted">{t("inviteIntro")}</p>
          <InviteForm partnerId={partnerId} />
        </section>
      ) : null}

      {isOwner && open.length ? (
        <section aria-labelledby="invites-heading" className={CARD}>
          <h2 id="invites-heading" className="text-lg font-semibold">
            {t("openInvitesHeading")}
          </h2>
          <ul className="flex flex-col gap-4">
            {open.map((i) => (
              <li
                key={i.id}
                className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="break-all font-semibold">{i.email}</p>
                  <p className="text-sm text-muted">
                    {t(`roles.${i.role}`)} · {t("invitedOn", { date: date.format(new Date(i.created_at)) })}
                  </p>
                </div>
                <RevokeInvite partnerId={partnerId} inviteId={i.id} email={i.email} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="members-heading" className={CARD}>
        <h2 id="members-heading" className="text-lg font-semibold">
          {t("membersHeading")}
        </h2>
        <ul className="flex flex-col gap-4">
          {members.map((m) => {
            const name = m.full_name || m.email || t("unnamed");
            return (
              <li key={m.member_id} className="flex flex-col gap-3 border-t border-border pt-3 first:border-t-0 first:pt-0">
                <div className="min-w-0">
                  <p className="break-words font-semibold">
                    {name}
                    {m.user_id === result.user.id ? <span className="font-normal text-muted"> ({t("you")})</span> : null}
                  </p>
                  {m.email && m.full_name ? <p className="break-all text-sm text-muted">{m.email}</p> : null}
                  <p className="text-sm">
                    {t(`roles.${m.role}`)}
                    {m.active ? null : <span className="text-muted"> · {t("inactive")}</span>}
                    {vetted.has(m.user_id) ? <span className="ml-2 inline-flex rounded-full bg-ink px-2 text-xs font-semibold text-white">{t("vetted")}</span> : null}
                  </p>
                </div>
                {isOwner ? (
                  <MemberControls partnerId={partnerId} memberId={m.member_id} role={m.role} active={m.active} name={name}
                    lastOwner={leavesNoOwner(members, m.member_id, { active: false })} />
                ) : null}
              </li>
            );
          })}
        </ul>
        {isOwner ? <p className="text-sm text-muted">{t("lastOwnerNote")}</p> : null}
      </section>
    </>
  );
}
