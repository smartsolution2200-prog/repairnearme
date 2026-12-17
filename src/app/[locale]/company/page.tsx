import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat } from "@/lib/jobs/load";
import type { JobStatus } from "@/lib/jobs/status";
import { companyDevices, myCompanies } from "@/lib/business/load";
import { getBrands } from "@/lib/catalogue";
import type { BusinessRole, Company, CompanyDevice } from "@/lib/business/validation";
import { acceptCompanyInvite, inviteCompanyMember, revokeCompanyInvite, saveCompanyDevice, setCompanyDeviceActive, updateCompanyMember } from "@/lib/business/actions";
import { FormMessage } from "@/components/auth/FormParts";
import { StatusBadge } from "@/components/jobs/JobParts";
import CompanyForm from "@/components/business/CompanyForm";

const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";
const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-card";
const NOTICES = ["created", "saved", "invited", "revoked", "joined", "memberSaved", "deviceAdded", "deviceSaved", "deviceRetired", "deviceRestored"] as const;
const ERRORS = ["notAllowed", "inviteEmail", "alreadyMember", "alreadyInvited", "deviceLabel", "deviceField", "serialTaken", "generic"] as const;

type Member = { member_id: string; full_name: string | null; email: string; role: BusinessRole; active: boolean };
type Invite = { id: string; email: string; role: BusinessRole; created_at: string };
type MyInvite = { invite_id: string; business_name: string; role: BusinessRole };
type CompanyJob = {
  job_id: string; reference: string; status: JobStatus; created_at: string; booked_by: string; shop: string;
  category_id: string; brand_id: string | null; device_model: string | null; device_id: string | null; device_label: string | null;
};
type Named = { id: string; name_da: string; name_en: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/company">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Business" });
  return { title: t("title"), robots: { index: false } };
}

export default async function CompanyPage({ params, searchParams }: PageProps<"/[locale]/company">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Business" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <CompanyArea locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CompanyArea({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const result = await getUserAccess();
  if (!result) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/company` } }, locale });
  const t = await getTranslations({ locale, namespace: "Business" });
  const sp = await searchParams;
  const supabase = await createClient();
  const [companies, invites] = await Promise.all([myCompanies(result.user.id), supabase.rpc("my_business_invites")]);
  if (invites.error) console.error("company invites load failed", invites.error.code);
  const notice = NOTICES.find((n) => n === sp.done);
  const error = ERRORS.find((e) => e === sp.error) ?? (sp.error ? "generic" : null);
  const myInvites = (invites.data ?? []) as MyInvite[];

  return (
    <>
      <p>
        <Link href="/account" className="text-sm font-semibold text-primary underline">{t("backToAccount")}</Link>
      </p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {notice ? <FormMessage tone="success">{t(`notices.${notice}`)}</FormMessage> : null}
      {error || !companies || invites.error ? <FormMessage tone="error">{t(`pageErrors.${error ?? "generic"}`)}</FormMessage> : null}

      {myInvites.length ? (
        <section aria-labelledby="my-invites" className="flex flex-col gap-3 rounded-card border border-primary p-4">
          <h2 id="my-invites" className="text-lg font-semibold">{t("myInvitesHeading")}</h2>
          <ul className="flex flex-col gap-2">
            {myInvites.map((i) => (
              <li key={i.invite_id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="break-words">{t("invitedAs", { company: i.business_name, role: t(`roles.${i.role}`) })}</span>
                <form action={acceptCompanyInvite}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="inviteId" value={i.invite_id} />
                  <button type="submit" className={BUTTON} aria-label={t("acceptFor", { company: i.business_name })}>{t("accept")}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {companies && companies.length ? (
        companies.map((c) => <CompanySection key={c.id} company={c} locale={locale} />)
      ) : companies ? (
        <>
          <p className="rounded-card border border-border p-4">{t("noCompany")}</p>
          <CompanyForm />
        </>
      ) : null}
      <p className="text-sm text-muted">{t("laterNote")}</p>
    </>
  );
}

async function CompanySection({ company: c, locale }: { company: Company; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Business" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const manage = c.role === "owner" || c.role === "admin";
  const supabase = await createClient();
  const [team, invites, jobs, cats, brands, devices, brandList] = await Promise.all([
    supabase.rpc("business_team", { p_business_id: c.id }),
    manage
      ? supabase.from("business_invites").select("id, email, role, created_at").eq("business_id", c.id)
          .is("accepted_at", null).is("revoked_at", null).order("created_at")
      : Promise.resolve({ data: [], error: null }),
    manage ? supabase.rpc("business_jobs", { p_business_id: c.id }) : Promise.resolve({ data: [], error: null }),
    manage ? supabase.from("service_categories").select("id, name_da, name_en") : Promise.resolve({ data: [], error: null }),
    manage ? supabase.from("brands").select("id, name_da, name_en") : Promise.resolve({ data: [], error: null }),
    companyDevices([c.id]),
    getBrands(locale),
  ]);
  const failed = team.error || invites.error || jobs.error || !devices;
  if (failed) console.error("company load failed", team.error?.code, invites.error?.code, jobs.error?.code);
  const members = (team.data ?? []) as Member[];
  const open = (invites.data ?? []) as Invite[];
  const list = (jobs.data ?? []) as CompanyJob[];
  const nameOf = (rows: Named[] | null, id: string | null) => {
    const r = rows?.find((x) => x.id === id);
    return r ? (locale === "da" ? r.name_da : r.name_en) : "";
  };
  const date = dateTimeFormat(locale);
  const headingId = `company-${c.id}`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <header className="flex flex-col gap-1 rounded-card border border-border p-4">
        <h2 id={headingId} className="break-words text-2xl font-bold tracking-tight">{c.name}</h2>
        <p className="text-sm text-muted">{t("yourRole", { role: t(`roles.${c.role}`) })}</p>
        <p className="break-words">{t("cvrLine", { cvr: c.cvr })} · {c.street}, {c.postcode} {c.city}</p>
        <p className="break-words text-sm">{t("invoiceLine", { email: c.invoiceEmail })}</p>
      </header>
      {failed ? <FormMessage tone="error">{t("pageErrors.generic")}</FormMessage> : null}

      <p>
        <Link href="/find-repair" className={BUTTON}>{t("bookForCompany")}</Link>
      </p>
      <p className="text-sm text-muted">{t("bookHint")}</p>

      {manage ? (
        <section aria-labelledby={`${headingId}-jobs`} className="flex flex-col gap-3">
          <h3 id={`${headingId}-jobs`} className="text-xl font-semibold">{t("jobsHeading")}</h3>
          {list.length ? (
            <ul className="flex flex-col gap-2">
              {list.map((j) => (
                <li key={j.job_id} className="flex min-w-0 flex-col gap-1 rounded-card border border-border p-4">
                  <p className="flex flex-wrap items-center gap-3">
                    <Link href={{ pathname: "/booking", query: { id: j.job_id } }} className="font-semibold text-primary underline">{j.reference}</Link>
                    <StatusBadge status={j.status} label={tj(`status.${j.status}`)} />
                  </p>
                  <p className="break-words text-sm">
                    {[j.device_label, nameOf(cats.data as Named[] | null, j.category_id), nameOf(brands.data as Named[] | null, j.brand_id), j.device_model].filter(Boolean).join(" · ")}
                  </p>
                  <p className="break-words text-sm text-muted">
                    {t("jobLine", { who: j.booked_by, shop: j.shop, date: date.format(new Date(j.created_at)) })}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-card border border-border p-4 text-muted">{t("jobsEmpty")}</p>
          )}
        </section>
      ) : (
        <p className="rounded-card border border-border p-4">
          {t("employeeNote")}{" "}
          <Link href="/bookings" className="font-semibold text-primary underline">{t("myBookings")}</Link>
        </p>
      )}

      <Devices company={c} devices={devices ?? []} jobs={list} brands={brandList ?? []} manage={manage} locale={locale} />

      <section aria-labelledby={`${headingId}-team`} className="flex flex-col gap-3">
        <h3 id={`${headingId}-team`} className="text-xl font-semibold">{t("teamHeading")}</h3>
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.member_id} className="flex flex-col gap-3 rounded-card border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col">
                <span className="break-words font-semibold">{m.full_name || m.email}</span>
                {m.full_name ? <span className="break-all text-sm text-muted">{m.email}</span> : null}
                <span className="text-sm">{t(`roles.${m.role}`)}{m.active ? "" : ` · ${t("inactive")}`}</span>
              </div>
              {c.role === "owner" && m.role !== "owner" ? (
                <form action={updateCompanyMember} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="memberId" value={m.member_id} />
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`role-${m.member_id}`} className="text-sm font-semibold">{t("roleLabel")}</label>
                    <select id={`role-${m.member_id}`} name="role" defaultValue={m.role} className={INPUT}>
                      <option value="admin">{t("roles.admin")}</option>
                      <option value="employee">{t("roles.employee")}</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`active-${m.member_id}`} className="text-sm font-semibold">{t("accessLabel")}</label>
                    <select id={`active-${m.member_id}`} name="active" defaultValue={m.active ? "1" : "0"} className={INPUT}>
                      <option value="1">{t("accessOn")}</option>
                      <option value="0">{t("accessOff")}</option>
                    </select>
                  </div>
                  <button type="submit" className={OUTLINE} aria-label={t("saveMemberFor", { who: m.full_name || m.email })}>{t("saveMember")}</button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {manage ? (
        <section aria-labelledby={`${headingId}-invite`} className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
          <h3 id={`${headingId}-invite`} className="text-xl font-semibold">{t("inviteHeading")}</h3>
          <p className="text-sm text-muted">{t("inviteHint")}</p>
          <form action={inviteCompanyMember} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="businessId" value={c.id} />
            <div className="flex flex-1 flex-col gap-1.5">
              <label htmlFor={`invite-email-${c.id}`} className="text-sm font-semibold">{t("inviteEmail")}</label>
              <input id={`invite-email-${c.id}`} name="email" type="email" required maxLength={254} autoComplete="off" className={INPUT} />
            </div>
            {c.role === "owner" ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`invite-role-${c.id}`} className="text-sm font-semibold">{t("roleLabel")}</label>
                <select id={`invite-role-${c.id}`} name="role" defaultValue="employee" className={INPUT}>
                  <option value="employee">{t("roles.employee")}</option>
                  <option value="admin">{t("roles.admin")}</option>
                </select>
              </div>
            ) : (
              <input type="hidden" name="role" value="employee" />
            )}
            <button type="submit" className={BUTTON}>{t("invite")}</button>
          </form>
          {open.length ? (
            <>
              <h4 className="font-semibold">{t("openInvites")}</h4>
              <ul className="flex flex-col gap-2">
                {open.map((i) => (
                  <li key={i.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <span className="break-all">{i.email} · {t(`roles.${i.role}`)}</span>
                    {c.role === "owner" || i.role === "employee" ? (
                      <form action={revokeCompanyInvite}>
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="inviteId" value={i.id} />
                        <button type="submit" className={OUTLINE} aria-label={t("revokeFor", { email: i.email })}>{t("revoke")}</button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}

      {manage ? <CompanyForm company={c} /> : null}
    </section>
  );
}

async function Devices({ company: c, devices, jobs, brands, manage, locale }: {
  company: Company; devices: CompanyDevice[]; jobs: CompanyJob[]; brands: { slug: string; name: string }[]; manage: boolean; locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "Business" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const brandName = (slug: string | null) => brands.find((b) => b.slug === slug)?.name ?? "";
  const id = `devices-${c.id}`;
  const form = (d?: CompanyDevice) => {
    const p = d ? `dev-${d.id}` : `dev-new-${c.id}`;
    const f = (name: string, label: string, value: string | null, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${p}-${name}`} className="text-sm font-semibold">{label}</label>
        <input id={`${p}-${name}`} name={name} defaultValue={value ?? ""} className={`${INPUT} w-full`} {...props} />
      </div>
    );
    return (
      <form action={saveCompanyDevice} className="flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="businessId" value={c.id} />
        {d ? <input type="hidden" name="deviceId" value={d.id} /> : null}
        {f("label", t("device.label"), d?.label ?? null, { required: true, maxLength: 100 })}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${p}-brand`} className="text-sm font-semibold">{t("device.brand")}</label>
            <select id={`${p}-brand`} name="brand" defaultValue={d?.brand ?? ""} className={`${INPUT} w-full`}>
              <option value="">{t("device.noBrand")}</option>
              {brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
            </select>
          </div>
          {f("deviceModel", t("device.model"), d?.deviceModel ?? null, { maxLength: 100 })}
          {f("serialNumber", t("device.serial"), d?.serialNumber ?? null, { maxLength: 64, autoComplete: "off" })}
          {f("assignedTo", t("device.assignedTo"), d?.assignedTo ?? null, { maxLength: 200 })}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${p}-notes`} className="text-sm font-semibold">{t("device.notes")}</label>
          <textarea id={`${p}-notes`} name="notes" rows={2} maxLength={500} defaultValue={d?.notes ?? ""}
            className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground" />
        </div>
        <div>
          <button type="submit" className={BUTTON}>{t(d ? "device.save" : "device.add")}</button>
        </div>
      </form>
    );
  };

  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-xl font-semibold">{t("device.heading")}</h3>
      <p className="text-sm text-muted">{t(manage ? "device.introManage" : "device.introEmployee")}</p>
      {devices.length ? (
        <ul className="flex flex-col gap-2">
          {devices.map((d) => {
            const repairs = jobs.filter((j) => j.device_id === d.id);
            return (
              <li key={d.id} className="flex min-w-0 flex-col gap-2 rounded-card border border-border p-4">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="break-words font-semibold">{d.label}</span>
                  {d.active ? null : <span className="rounded-full border border-border px-2 text-sm">{t("device.retired")}</span>}
                </p>
                <p className="break-words text-sm">
                  {[brandName(d.brand), d.deviceModel, d.serialNumber ? t("device.serialLine", { serial: d.serialNumber }) : null,
                    d.assignedTo ? t("device.usedBy", { who: d.assignedTo }) : null].filter(Boolean).join(" · ") || t("device.noDetails")}
                </p>
                {d.notes ? <p className="whitespace-pre-line break-words text-sm text-muted">{d.notes}</p> : null}
                {manage ? (
                  repairs.length ? (
                    <ul className="flex flex-col gap-1 text-sm" aria-label={t("device.repairsFor", { device: d.label })}>
                      {repairs.map((j) => (
                        <li key={j.job_id}>
                          <Link href={{ pathname: "/booking", query: { id: j.job_id } }} className="text-primary underline">{j.reference}</Link>
                          {" · "}{tj(`status.${j.status}`)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted">{t("device.noRepairs")}</p>
                  )
                ) : null}
                {manage ? (
                  <div className="flex flex-col gap-2">
                    <details>
                      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary">{t("device.edit", { device: d.label })}</summary>
                      <div className="pt-2">{form(d)}</div>
                    </details>
                    <form action={setCompanyDeviceActive}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="deviceId" value={d.id} />
                      <input type="hidden" name="active" value={d.active ? "0" : "1"} />
                      <button type="submit" className={OUTLINE} aria-label={t(d.active ? "device.retireFor" : "device.restoreFor", { device: d.label })}>
                        {t(d.active ? "device.retire" : "device.restore")}
                      </button>
                    </form>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card border border-border p-4 text-muted">{t("device.empty")}</p>
      )}
      {manage ? (
        <div className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
          <h4 className="text-lg font-semibold">{t("device.addHeading")}</h4>
          {form()}
        </div>
      ) : null}
    </section>
  );
}
