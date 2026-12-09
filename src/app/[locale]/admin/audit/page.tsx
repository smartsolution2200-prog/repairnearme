import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat } from "@/lib/jobs/load";
import { FormMessage } from "@/components/auth/FormParts";

// Action prefixes written by the database functions (private.write_audit_log).
const AREAS = ["partner.", "repair_job.", "support.", "role.", "user.", "commission."] as const;
const PAGE = 50;
const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";

type Row = {
  id: number;
  created_at: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  actor_id: string | null;
  actor_email: string | null;
};

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/audit">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminAudit" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminAuditPage({ params, searchParams }: PageProps<"/[locale]/admin/audit">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminAudit" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminAudit locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Where an entry points to, when the app has a page for it. */
function entityHref(type: string, id: string | null) {
  if (!id) return null;
  if (type === "repair_job") return { pathname: "/booking" as const, query: { id } };
  if (type === "support_ticket") return { pathname: "/support" as const, query: { id } };
  if (type === "partner") return { pathname: "/repair-shop" as const, query: { id } };
  return null;
}

async function AdminAudit({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: non-admins get a 404. The database function checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminAudit" });
  const sp = await searchParams;
  const area = AREAS.find((a) => a === sp.area) ?? "";
  const entity = typeof sp.entity === "string" ? sp.entity.trim().slice(0, 100) : "";
  const before = typeof sp.before === "string" && /^\d{1,18}$/.test(sp.before) ? Number(sp.before) : null;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_audit_log", {
    p_action: area || null,
    p_entity_id: entity || null,
    p_before: before,
    p_limit: PAGE + 1,
  });
  if (error) console.error("audit log load failed", error.code);
  const rows = ((data ?? []) as Row[]);
  const shown = rows.slice(0, PAGE);
  const next = rows.length > PAGE ? shown[shown.length - 1].id : null;
  const date = dateTimeFormat(locale);
  const query = (extra: Record<string, string>) => ({ ...(area ? { area } : {}), ...(entity ? { entity } : {}), ...extra });

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {error ? <FormMessage tone="error">{t("loadError")}</FormMessage> : null}

      <form role="search" action="" className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="audit-area" className="text-sm font-semibold">{t("areaLabel")}</label>
          <select id="audit-area" name="area" defaultValue={area} className={INPUT}>
            <option value="">{t("areas.all")}</option>
            {AREAS.map((a) => <option key={a} value={a}>{t(`areas.${a.slice(0, -1)}`)}</option>)}
          </select>
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <label htmlFor="audit-entity" className="text-sm font-semibold">{t("entityLabel")}</label>
          <input id="audit-entity" name="entity" type="search" defaultValue={entity} maxLength={100} className={INPUT}
            aria-describedby="audit-entity-hint" />
          <p id="audit-entity-hint" className="text-sm text-muted">{t("entityHint")}</p>
        </div>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover sm:mb-7">
          {t("filter")}
        </button>
      </form>

      {shown.length === 0 ? (
        <p className="rounded-card border border-border p-6 text-muted">{t("empty")}</p>
      ) : (
        <ol className="flex flex-col gap-2" aria-label={t("listLabel")}>
          {shown.map((r) => {
            const href = entityHref(r.entity_type, r.entity_id);
            return (
              <li key={r.id} className="flex min-w-0 flex-col gap-1 rounded-card border border-border p-4">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <code className="break-all font-semibold">{r.action}</code>
                  <span className="text-sm text-muted">{date.format(new Date(r.created_at))}</span>
                </p>
                <p className="break-words text-sm">
                  {t("by", { who: r.actor_email ?? (r.actor_id ? t("deletedUser") : t("system")) })}
                  {" · "}
                  {href ? (
                    <Link href={href} className="text-primary underline">{r.entity_type} {r.entity_id}</Link>
                  ) : (
                    <span>{r.entity_type}{r.entity_id ? ` ${r.entity_id}` : ""}</span>
                  )}
                </p>
                {r.details && Object.keys(r.details).length ? (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted">{t("details")}</summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-card p-3">{JSON.stringify(r.details, null, 2)}</pre>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <nav aria-label={t("pagesLabel")} className="flex flex-wrap gap-3">
        {before ? (
          <Link href={{ pathname: "/admin/audit", query: query({}) }} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 font-semibold hover:bg-card">
            {t("newest")}
          </Link>
        ) : null}
        {next ? (
          <Link href={{ pathname: "/admin/audit", query: query({ before: String(next) }) }} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 font-semibold hover:bg-card">
            {t("older")}
          </Link>
        ) : null}
      </nav>
      <p className="text-sm text-muted">{t("note")}</p>
    </>
  );
}
