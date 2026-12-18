import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { getCategories, getDeviceTypes } from "@/lib/catalogue";
import { SITE } from "@/lib/site";
import { reviewTechnicianApplication } from "@/lib/technicians/actions";
import { TECH_STATUSES, type TechStatus, missingForApproval, nextTechStatuses } from "@/lib/technicians/validation";
import { FormMessage } from "@/components/auth/FormParts";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/technicians/applications">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminTechApps" });
  return { title: t("title"), robots: { index: false } };
}

type App = {
  id: string; status: TechStatus; full_name: string; phone: string; email: string; area: string; cvr: string | null;
  device_types: string[]; repair_types: string[]; years_experience: number; experience: string; own_tools: boolean;
  transport: "car" | "bike" | "public"; ref1_name: string; ref1_phone: string; ref2_name: string; ref2_phone: string;
  file_paths: string[]; admin_notes: string | null; test_result: "passed" | "failed" | null; test_note: string | null;
  record_seen_on: string | null; contract_signed_on: string | null; allowed_repair_types: string[]; max_open_jobs: number | null; partner_id: string | null; created_at: string; decided_at: string | null;
};
const COLS = "id, status, full_name, phone, email, area, cvr, device_types, repair_types, years_experience, experience, own_tools, transport, ref1_name, ref1_phone, ref2_name, ref2_phone, file_paths, admin_notes, test_result, test_note, record_seen_on, contract_signed_on, allowed_repair_types, max_open_jobs, partner_id, created_at, decided_at";
const BOX = "flex flex-col gap-3 rounded-card border border-border bg-background p-4";
const SMALL_BTN = "btn min-h-11 border-2 border-ink bg-background px-4 text-sm text-ink hover:bg-ink hover:text-white";

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/technicians/applications">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminTechApps">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "AdminTechApps" });
  const sp = await searchParams;
  const show = typeof sp.show === "string" && (TECH_STATUSES as readonly string[]).includes(sp.show) ? (sp.show as TechStatus) : "open";
  const open = typeof sp.open === "string" ? sp.open : "";
  const result = typeof sp.result === "string" ? sp.result : "";
  const supabase = await createClient();
  let q = supabase.from("technician_applications").select(COLS).order("created_at", { ascending: false }).limit(200);
  q = show === "open" ? q.in("status", ["applied", "interview", "trial"]) : q.eq("status", show);
  const [{ data, error }, partnersRes, devices, repairs] = await Promise.all([
    q,
    supabase.from("partners").select("id, display_name, cvr").eq("status", "approved").order("display_name"),
    getDeviceTypes(locale),
    getCategories(locale),
  ]);
  if (error) {
    console.error("technician applications load", error.code);
    return <p role="alert" className="text-danger">{t("loadError")}</p>;
  }
  const apps = (data ?? []) as App[];
  const partners = (partnersRes.data ?? []) as { id: string; display_name: string; cvr: string }[];
  const house = partners.find((p) => p.cvr === SITE.company.cvr)?.id ?? partners[0]?.id ?? "";
  const names = new Map([...(devices ?? []), ...(repairs ?? [])].map((i) => [i.slug, i.name]));
  const files = await Promise.all(apps.map(async (a) =>
    a.file_paths.length ? ((await supabase.storage.from("technician-files").createSignedUrls(a.file_paths, 600)).data ?? []) : []));
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium" });
  const fmt = (d: string) => date.format(new Date(d));
  const hidden = (a: App) => (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="applicationId" value={a.id} />
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <p><Link href="/admin/technicians" className="text-sm font-semibold text-primary underline">{t("toTeams")}</Link></p>
      {result ? (
        <FormMessage tone={result === "saved" ? "success" : "error"}>{t(`results.${["saved", "requirements", "partner", "transition", "closed", "level"].includes(result) ? result : "failed"}`)}</FormMessage>
      ) : null}
      <nav aria-label={t("filterLabel")} className="flex flex-wrap gap-2">
        {(["open", ...TECH_STATUSES] as const).map((s) => (
          <Link key={s} href={{ pathname: "/admin/technicians/applications", query: { show: s } }} aria-current={s === show ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${s === show ? "border-ink bg-ink text-white" : "border-border hover:border-ink"}`}>
            {t(`filters.${s}`)}
          </Link>
        ))}
      </nav>
      {!apps.length ? <p className="text-muted">{t("empty")}</p> : null}
      <ul className="flex flex-col gap-4">
        {apps.map((a, i) => {
          const missing = missingForApproval({ testResult: a.test_result, recordSeenOn: a.record_seen_on, contractSignedOn: a.contract_signed_on, maxOpenJobs: a.max_open_jobs });
          const closed = a.status === "approved" || a.status === "rejected";
          return (
            <li key={a.id}>
              <details open={open === a.id || apps.length === 1} className="group rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)]">
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
                  <span className="min-w-0 break-words font-semibold">{a.full_name} · {a.area}</span>
                  <span className="text-sm text-muted">{t(`statuses.${a.status}`)} · {fmt(a.created_at)}</span>
                </summary>
                <div className="flex flex-col gap-4 border-t border-border p-4">
                  <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                    <div><dt className="font-semibold">{t("f.contact")}</dt><dd className="break-all">{a.phone} · {a.email}</dd></div>
                    <div><dt className="font-semibold">{t("f.cvr")}</dt><dd>{a.cvr ?? t("none")}</dd></div>
                    <div><dt className="font-semibold">{t("f.devices")}</dt><dd>{a.device_types.map((s) => names.get(s) ?? s).join(", ")}</dd></div>
                    <div><dt className="font-semibold">{t("f.repairs")}</dt><dd>{a.repair_types.map((s) => names.get(s) ?? s).join(", ")}</dd></div>
                    <div><dt className="font-semibold">{t("f.years")}</dt><dd>{a.years_experience}</dd></div>
                    <div><dt className="font-semibold">{t("f.equipment")}</dt><dd>{a.own_tools ? t("ownToolsYes") : t("ownToolsNo")} · {t(`transport.${a.transport}`)}</dd></div>
                    <div className="sm:col-span-2"><dt className="font-semibold">{t("f.experience")}</dt><dd className="whitespace-pre-line break-words">{a.experience}</dd></div>
                    <div className="sm:col-span-2"><dt className="font-semibold">{t("f.references")}</dt><dd>{a.ref1_name} ({a.ref1_phone}) · {a.ref2_name} ({a.ref2_phone})</dd></div>
                    <div className="sm:col-span-2"><dt className="font-semibold">{t("f.files")}</dt><dd>
                      {files[i].length ? (
                        <ul className="flex flex-wrap gap-3">
                          {files[i].map((f, n) => f.signedUrl ? (
                            <li key={f.path ?? n}><a href={f.signedUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">{t("file", { n: n + 1 })}</a></li>
                          ) : null)}
                        </ul>
                      ) : t("none")}
                    </dd></div>
                    <div className="sm:col-span-2"><dt className="font-semibold">{t("f.consents")}</dt><dd>{t("consentsGiven")}</dd></div>
                  </dl>

                  <form action={reviewTechnicianApplication} className={BOX}>
                    {hidden(a)}
                    <input type="hidden" name="action" value="notes" />
                    <label htmlFor={`notes-${a.id}`} className="text-sm font-semibold">{t("notes")}</label>
                    <textarea id={`notes-${a.id}`} name="note" rows={3} maxLength={4000} defaultValue={a.admin_notes ?? ""}
                      className="rounded-lg border border-muted bg-background px-3 py-2 text-base" />
                    <button type="submit" className={`${SMALL_BTN} self-start`}>{t("saveNotes")}</button>
                  </form>

                  {!closed ? (
                    <div className="grid gap-3 sm:grid-cols-3">
                      <form action={reviewTechnicianApplication} className={BOX}>
                        {hidden(a)}
                        <input type="hidden" name="action" value="test" />
                        <fieldset className="flex flex-col gap-1">
                          <legend className="text-sm font-semibold">{t("test")}</legend>
                          {(["passed", "failed"] as const).map((r) => (
                            <label key={r} className="inline-flex min-h-11 items-center gap-2">
                              <input type="radio" name="value" value={r} defaultChecked={a.test_result === r} required className="h-5 w-5 accent-[var(--primary)]" />
                              {t(`testResult.${r}`)}
                            </label>
                          ))}
                        </fieldset>
                        <label htmlFor={`tn-${a.id}`} className="text-sm">{t("testNote")}</label>
                        <input id={`tn-${a.id}`} name="note" maxLength={1000} defaultValue={a.test_note ?? ""} className="min-h-11 rounded-lg border border-muted bg-background px-3 text-base" />
                        <button type="submit" className={`${SMALL_BTN} self-start`}>{t("save")}</button>
                      </form>
                      <form action={reviewTechnicianApplication} className={BOX}>
                        {hidden(a)}
                        <input type="hidden" name="action" value="record" />
                        <input type="hidden" name="value" value={a.record_seen_on ? "no" : "yes"} />
                        <p className="text-sm font-semibold">{t("record.label")}</p>
                        <p className="text-sm">{a.record_seen_on ? t("record.done", { date: fmt(a.record_seen_on) }) : t("record.notYet")}</p>
                        <p className="text-xs text-muted">{t("record.privacy")}</p>
                        <button type="submit" className={`${SMALL_BTN} mt-auto self-start`}>{a.record_seen_on ? t("record.undo") : t("record.mark")}</button>
                      </form>
                      <div className={BOX}>
                        <p className="text-sm font-semibold">{t("contract.label")}</p>
                        <p className="text-sm">{a.contract_signed_on ? t("contract.done", { date: fmt(a.contract_signed_on) }) : t("contract.notYet")}</p>
                        <p className="text-xs text-muted">{t("contract.help")}</p>
                        <Link href="/admin/contracts" className={`${SMALL_BTN} mt-auto self-start`}>{t("contract.link")}</Link>
                      </div>
                    </div>
                  ) : null}

                  {a.status !== "rejected" ? (
                    <form action={reviewTechnicianApplication} className={BOX}>
                      {hidden(a)}
                      <input type="hidden" name="action" value="level" />
                      <p className="text-sm font-semibold">{t("level.label")}</p>
                      <p className="text-sm text-muted">{t("level.help")}</p>
                      <fieldset>
                        <legend className="text-sm font-semibold">{t("level.types")}</legend>
                        <div className="grid sm:grid-cols-2">
                          {(repairs ?? []).map((r) => (
                            <label key={r.slug} className="flex min-h-11 items-center gap-2">
                              <input type="checkbox" name="types" value={r.slug} defaultChecked={a.allowed_repair_types.includes(r.slug)} className="h-5 w-5 accent-[var(--primary)]" />
                              <span>{r.name}{a.repair_types.includes(r.slug) ? "" : <span className="text-sm text-muted"> · {t("level.notApplied")}</span>}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <label htmlFor={`max-${a.id}`} className="text-sm font-semibold">{t("level.max")}</label>
                      <input id={`max-${a.id}`} name="max" type="number" required min={1} max={100} defaultValue={a.max_open_jobs ?? ""} className="min-h-11 w-28 rounded-lg border border-muted bg-background px-3 text-base" />
                      <button type="submit" className={`${SMALL_BTN} self-start`}>{t("level.save")}</button>
                    </form>
                  ) : null}

                  {!closed ? (
                    <div className={BOX}>
                      <p className="text-sm font-semibold">{t("nextStep")}</p>
                      <div className="flex flex-wrap items-end gap-3">
                        {nextTechStatuses(a.status).map((s) => s === "approved" ? (
                          <form key={s} action={reviewTechnicianApplication} className="flex flex-wrap items-end gap-3">
                            {hidden(a)}
                            <input type="hidden" name="action" value="status" />
                            <input type="hidden" name="value" value="approved" />
                            <label className="flex flex-col gap-1 text-sm">
                              {t("joinShop")}
                              <select name="partnerId" defaultValue={house} className="min-h-11 rounded-lg border border-muted bg-background px-3 text-base">
                                {partners.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                              </select>
                            </label>
                            <button type="submit" disabled={missing.length > 0 || !partners.length} className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-50">{t("approve")}</button>
                          </form>
                        ) : (
                          <form key={s} action={reviewTechnicianApplication}>
                            {hidden(a)}
                            <input type="hidden" name="action" value="status" />
                            <input type="hidden" name="value" value={s} />
                            <button type="submit" className={s === "rejected" ? "btn min-h-11 border-2 border-danger bg-background text-danger hover:bg-danger-soft" : "btn btn-primary"}>{t(`moveTo.${s}`)}</button>
                          </form>
                        ))}
                      </div>
                      {a.status === "trial" && missing.length ? (
                        <p className="text-sm text-muted">{t("missing", { items: missing.map((m) => t(`missingItems.${m}`)).join(", ") })}</p>
                      ) : null}
                      <p className="text-xs text-muted">{t("mailNote")}</p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted">{a.decided_at ? t("decided", { date: fmt(a.decided_at) }) : null}</p>
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
