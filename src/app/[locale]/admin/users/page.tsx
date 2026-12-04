import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { confirmUserEmail } from "@/lib/admin/users-actions";
import { createClient } from "@/lib/supabase/server";
import { FormMessage } from "@/components/auth/FormParts";

type Raw = Record<string, string | string[] | undefined>;
type Row = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
};

const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/users">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminUsers" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminUsersPage({ params, searchParams }: PageProps<"/[locale]/admin/users">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminUsers" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminUsers locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminUsers({ locale, searchParams }: { locale: Locale; searchParams: Promise<Raw> }) {
  // Server-side check: non-admins get a 404. The database checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminUsers" });
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const show = sp.show === "all" ? "all" : "unconfirmed";

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_users", {
    p_search: q || null,
    p_unconfirmed_only: show === "unconfirmed",
  });
  if (error) console.error("admin list users failed", error.code);
  const rows = (data ?? []) as Row[];
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Copenhagen",
  });

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">
          {t("back")}
        </Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {sp.done ? <FormMessage tone="success">{t("confirmed")}</FormMessage> : null}
      {sp.error || error ? <FormMessage tone="error">{t("error")}</FormMessage> : null}

      <form method="get" role="search" className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1.5">
          <label htmlFor="user-search" className="text-sm font-semibold">
            {t("searchLabel")}
          </label>
          <input id="user-search" name="q" type="search" defaultValue={q} maxLength={100} className={INPUT} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="user-show" className="text-sm font-semibold">
            {t("showLabel")}
          </label>
          <select id="user-show" name="show" defaultValue={show} className={INPUT}>
            <option value="unconfirmed">{t("showUnconfirmed")}</option>
            <option value="all">{t("showAll")}</option>
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          {t("search")}
        </button>
      </form>

      {rows.length === 0 && !error ? (
        <p className="rounded-card border border-border p-6 text-muted">
          {show === "unconfirmed" ? t("emptyUnconfirmed") : t("empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.map((u) => (
            <li
              key={u.user_id}
              className="flex flex-col gap-3 rounded-card border border-border p-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="break-all font-semibold">{u.email}</p>
                {u.full_name ? <p className="break-words">{u.full_name}</p> : null}
                <p className="text-sm text-muted">{t("signedUp", { date: date.format(new Date(u.created_at)) })}</p>
                <p className="text-sm">
                  {u.email_confirmed_at
                    ? t("confirmedOn", { date: date.format(new Date(u.email_confirmed_at)) })
                    : <span className="font-semibold text-danger">{t("notConfirmed")}</span>}
                </p>
              </div>
              {u.email_confirmed_at ? null : (
                <form action={confirmUserEmail}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="userId" value={u.user_id} />
                  <input type="hidden" name="q" value={q} />
                  <input type="hidden" name="show" value={show} />
                  <button
                    type="submit"
                    aria-label={t("confirmFor", { email: u.email ?? "" })}
                    className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover"
                  >
                    {t("confirm")}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">{t("note")}</p>
    </>
  );
}
