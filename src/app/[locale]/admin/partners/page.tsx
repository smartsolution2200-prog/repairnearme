import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { reviewPartner } from "@/lib/partners/actions";
import { reviewAuthorisation } from "@/lib/partners/authorisation-actions";
import { AUTHORISATION_BADGE, type AuthorisationRow } from "@/lib/partners/authorisations";
import { PARTNER_STATUSES, type PartnerStatus } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { FormMessage } from "@/components/auth/FormParts";

type Raw = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/admin/partners">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.admin" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminPartnersPage({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/partners">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.admin" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminPartners locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

type Row = {
  id: string;
  legal_name: string;
  display_name: string;
  cvr: string;
  email: string;
  phone: string | null;
  website: string | null;
  description: string | null;
  contact_name: string | null;
  status: PartnerStatus;
  status_reason: string | null;
  offers_dropoff: boolean;
  offers_pickup: boolean;
  offers_home_visit: boolean;
  created_at: string;
  partner_locations: { street: string; postcode: string; city: string }[];
  partner_services: { active: boolean; category: { name_da: string; name_en: string } | null }[];
  service_areas: { radius_km: number }[];
  partner_authorisations: AuthorisationRow[];
};

async function AdminPartners({ locale, searchParams }: { locale: Locale; searchParams: Promise<Raw> }) {
  // Server-side check: non-admins get a 404 (RLS also limits the rows).
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "Partners.admin" });
  const tp = await getTranslations({ locale, namespace: "Areas.partner" });
  const tt = await getTranslations({ locale, namespace: "Tasks" });
  const ta = await getTranslations({ locale, namespace: "Partners.authorisations" });
  const sp = await searchParams;
  const status: PartnerStatus = PARTNER_STATUSES.includes(sp.status as PartnerStatus)
    ? (sp.status as PartnerStatus)
    : "pending";

  const supabase = await createClient();
  const [{ data, error }, counts] = await Promise.all([
    supabase
      .from("partners")
      .select(
        "id, legal_name, display_name, cvr, email, phone, website, description, contact_name, status, status_reason, offers_dropoff, offers_pickup, offers_home_visit, created_at, partner_locations(street, postcode, city), " +
        "partner_services(active, category:service_categories(name_da, name_en)), service_areas(radius_km), partner_authorisations(partner_id, kind, number, status)",
      )
      .eq("status", status)
      .order("created_at", { ascending: status !== "pending" ? false : true })
      .limit(100),
    Promise.all(
      PARTNER_STATUSES.map(async (s) => {
        const { count } = await supabase
          .from("partners")
          .select("id", { count: "exact", head: true })
          .eq("status", s);
        return [s, count ?? 0] as const;
      }),
    ),
  ]);
  const rows = (data ?? []) as unknown as Row[];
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
      <h1 className="page-title">{t("title")}</h1>
      {sp.done ? <FormMessage tone="success">{t(`done.${String(sp.done)}`)}</FormMessage> : null}
      {sp.error || error ? <FormMessage tone="error">{t(sp.error === "contract" ? "errorContract" : "error")}</FormMessage> : null}
      {status === "pending" && rows.length ? (
        <p className="text-sm">{t("contractNote")} <Link href="/admin/contracts" className="font-semibold text-primary underline">{t("contractLink")}</Link></p>
      ) : null}

      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {counts.map(([s, n]) => (
            <li key={s}>
              <Link
                href={{ pathname: "/admin/partners", query: { status: s } }}
                aria-current={s === status ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${
                  s === status ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                }`}
              >
                {tp(`statuses.${s}`)} <span>({n})</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-card border border-border p-6 text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.map((p) => {
            const loc = p.partner_locations[0];
            const services = [
              p.offers_dropoff && t("services.dropoff"),
              p.offers_pickup && t("services.pickup"),
              p.offers_home_visit && t("services.homeVisit"),
            ].filter(Boolean);
            return (
              <li key={p.id} className="flex flex-col gap-4 rounded-card border border-border p-5">
                <div>
                  <h2 className="text-xl font-semibold">{p.display_name}</h2>
                  <p className="text-sm text-muted">{t("submitted", { date: date.format(new Date(p.created_at)) })}</p>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
                  <dt className="font-semibold">{t("fields.legalName")}</dt><dd>{p.legal_name}</dd>
                  <dt className="font-semibold">{t("fields.cvr")}</dt>
                  <dd>
                    {p.cvr}{" "}
                    <a
                      href={`https://datacvr.virk.dk/enhed/virksomhed/${p.cvr}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline"
                    >
                      {t("checkCvr")}
                    </a>
                  </dd>
                  <dt className="font-semibold">{t("fields.contactName")}</dt><dd>{p.contact_name ?? "–"}</dd>
                  <dt className="font-semibold">{t("fields.email")}</dt><dd className="break-all">{p.email}</dd>
                  <dt className="font-semibold">{t("fields.phone")}</dt><dd>{p.phone ?? "–"}</dd>
                  <dt className="font-semibold">{t("fields.website")}</dt><dd className="break-all">{p.website ?? "–"}</dd>
                  <dt className="font-semibold">{t("fields.address")}</dt>
                  <dd>{loc ? `${loc.street}, ${loc.postcode} ${loc.city}` : "–"}</dd>
                  <dt className="font-semibold">{t("fields.services")}</dt><dd>{services.join(", ") || "–"}</dd>
                  <dt className="font-semibold">{t("fields.trades")}</dt>
                  <dd>{p.partner_services.filter((s) => s.active && s.category).map((s) => (locale === "da" ? s.category!.name_da : s.category!.name_en)).join(", ") || "–"}</dd>
                  <dt className="font-semibold">{t("fields.area")}</dt>
                  <dd>{p.service_areas[0] ? t("areaKm", { km: Number(p.service_areas[0].radius_km) }) : "–"}</dd>
                  {p.description ? (<><dt className="font-semibold">{t("fields.description")}</dt><dd className="whitespace-pre-line">{p.description}</dd></>) : null}
                  {p.status_reason ? (<><dt className="font-semibold">{t("fields.reason")}</dt><dd>{p.status_reason}</dd></>) : null}
                </dl>
                {p.partner_authorisations.length ? (
                  <section className="flex flex-col gap-2 border-t border-border pt-4" aria-label={t("authorisations")}>
                    <h3 className="font-semibold">{t("authorisations")}</h3>
                    <p className="text-sm text-muted">
                      {t("authorisationHelp")}{" "}
                      <a href="https://www.sik.dk/registre/autorisationsregister" target="_blank" rel="noopener noreferrer" className="link">{t("authorisationRegister")}</a>
                    </p>
                    {p.partner_authorisations.map((a) => (
                      <form key={a.kind} action={reviewAuthorisation} className="flex flex-wrap items-center gap-2 text-sm">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="partnerId" value={p.id} />
                        <input type="hidden" name="kind" value={a.kind} />
                        <input type="hidden" name="back" value={status} />
                        <span className="font-semibold">{tt(`authorisation.${a.kind}`)}: {a.number}</span>
                        <span className={AUTHORISATION_BADGE[a.status]}>{ta(`status.${a.status}`)}</span>
                        {a.status !== "approved" ? <button type="submit" name="decision" value="approve" className="btn-primary">{t("authorisationApprove")}</button> : null}
                        {a.status !== "rejected" ? <button type="submit" name="decision" value="reject" className="btn-outline">{t("authorisationReject")}</button> : null}
                      </form>
                    ))}
                  </section>
                ) : null}
                <ReviewForms locale={locale} id={p.id} status={p.status} t={t} />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function ReviewForms({
  locale,
  id,
  status,
  t,
}: {
  locale: Locale;
  id: string;
  status: PartnerStatus;
  t: Awaited<ReturnType<typeof getTranslations<"Partners.admin">>>;
}) {
  const actions: ("approved" | "rejected" | "suspended")[] =
    status === "pending" ? ["approved", "rejected"]
    : status === "approved" ? ["suspended"]
    : ["approved"];
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap">
      {actions.map((a) => (
        <form key={a} action={reviewPartner} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="partnerId" value={id} />
          <input type="hidden" name="status" value={a} />
          <input type="hidden" name="back" value={status} />
          {a !== "approved" ? (
            <div className="flex flex-col gap-1">
              <label htmlFor={`reason-${id}-${a}`} className="text-sm font-semibold">
                {t("reasonLabel")}
              </label>
              <input
                id={`reason-${id}-${a}`}
                name="reason"
                maxLength={1000}
                className="min-h-11 rounded-lg border border-muted px-3"
              />
            </div>
          ) : null}
          <button
            type="submit"
            className={`inline-flex min-h-11 items-center justify-center rounded-full px-5 font-semibold ${
              a === "approved"
                ? "bg-primary text-primary-foreground hover:bg-primary-hover"
                : "border border-danger text-danger hover:bg-danger-soft"
            }`}
          >
            {t(`actions.${status === "approved" || a !== "approved" ? a : status === "pending" ? "approved" : "reactivate"}`)}
          </button>
        </form>
      ))}
    </div>
  );
}
