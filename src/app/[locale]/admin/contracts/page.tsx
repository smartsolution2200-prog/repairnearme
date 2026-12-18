import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { adminContractAction } from "@/lib/contracts/actions";
import { isOwnCompany } from "@/lib/contracts/load";
import { CONTRACT_KINDS, type ContractKind, type ContractState } from "@/lib/contracts/text";
import { dateTimeFormat } from "@/lib/jobs/load";
import { createClient } from "@/lib/supabase/server";
import { FormMessage } from "@/components/auth/FormParts";
import { PendingButton } from "@/components/site/PendingButton";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/contracts">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminContracts" });
  return { title: t("title"), robots: { index: false } };
}

type SP = Promise<Record<string, string | string[] | undefined>>;
type Version = {
  id: string; kind: ContractKind; version: number; status: "draft" | "approved" | "retired";
  body_da: string; body_en: string; reviewed_by: string | null; approved_at: string | null;
};
type Party = Omit<ContractState, "current"> & { required: boolean; check_note: string | null };

const INPUT = "min-h-11 w-full min-w-0 rounded-lg border border-muted bg-background px-3 text-base font-normal text-foreground";
const LABEL = "flex min-w-0 flex-col gap-1 text-sm font-semibold";
const LINK = "inline-flex min-h-11 items-center self-start font-semibold text-primary underline";

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/contracts">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminContracts">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "AdminContracts" });
  const tk = await getTranslations({ locale, namespace: "Contracts.kinds" });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_contracts");
  if (error) {
    console.error("admin contracts load failed", error.code);
    return <FormMessage tone="error">{t("errors.generic")}</FormMessage>;
  }
  const { versions, parties } = data as { versions: Version[]; parties: Party[] };
  const date = dateTimeFormat(locale);
  const hidden = (what: string, kind: ContractKind, id = "") => (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="what" value={what} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
    </>
  );
  const done = (["save", "open", "check", "uncheck"] as const).find((x) => x === sp.done);
  const problem = sp.error ? ((["open_questions", "company", "length"] as const).find((x) => x === sp.error) ?? "generic") : null;

  return (
    <>
      {done ? <FormMessage tone="success">{t(`done.${done}`)}</FormMessage> : null}
      {problem ? <FormMessage tone="error">{t(`errors.${problem}`)}</FormMessage> : null}
      {CONTRACT_KINDS.map((kind) => {
        const mine = versions.filter((v) => v.kind === kind);
        const draft = mine.find((v) => v.status === "draft");
        const open = mine.find((v) => v.status === "approved");
        const text = draft ?? open ?? mine[0];
        const list = parties.filter((p) => p.kind === kind && !isOwnCompany(p));
        return (
          <section key={kind} aria-labelledby={`c-${kind}`} className="surface flex flex-col gap-4">
            <div>
              <h2 id={`c-${kind}`} className="text-xl font-semibold">{tk(kind)}</h2>
              <p className={open ? "text-success" : "font-semibold text-danger"}>
                {open?.approved_at ? t("isOpen", { version: open.version, date: date.format(new Date(open.approved_at)) }) : t("isClosed")}
                {open?.reviewed_by ? ` · ${t("reviewedBy", { name: open.reviewed_by })}` : ""}
              </p>
            </div>

            {draft ? (
              <form action={adminContractAction} className="flex flex-col gap-3 rounded-card border border-border p-4">
                {hidden("open", kind, draft.id)}
                <p className="font-semibold">{t("openHeading", { version: draft.version })}</p>
                <label className={LABEL}>{t("reviewedByLabel")}<input name="reviewedBy" minLength={2} maxLength={200} className={INPUT} /></label>
                <label className="flex min-h-11 items-start gap-3">
                  <input type="checkbox" name="sure" value="1" required className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--primary)]" />
                  <span>{t(open ? "openSureNew" : "openSure")}</span>
                </label>
                <div><PendingButton className="btn-primary" pendingLabel={t("working")}>{t("open")}</PendingButton></div>
              </form>
            ) : null}

            <p className="flex flex-wrap gap-x-4">
              {mine.flatMap((v) => (["da", "en"] as const).map((l) => (
                <a key={v.id + l} href={`/api/contracts/pdf?version=${v.id}&lang=${l}`} className={LINK}>
                  {t("pdf", { version: v.version, lang: t(l === "da" ? "danish" : "english") })}
                </a>
              )))}
            </p>
            <details>
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary">{t("edit")}</summary>
              <form action={adminContractAction} className="flex flex-col gap-3">
                {hidden("save", kind)}
                <p className="text-sm text-muted">{t(draft ? "editHelp" : "editHelpNew")}</p>
                <label className={LABEL}>{t("danish")}
                  <textarea name="bodyDa" required rows={18} maxLength={60000} defaultValue={text?.body_da} className={`${INPUT} py-2`} /></label>
                <label className={LABEL}>{t("english")}
                  <textarea name="bodyEn" required rows={18} maxLength={60000} defaultValue={text?.body_en} className={`${INPUT} py-2`} /></label>
                <div><PendingButton className="btn-outline" pendingLabel={t("working")}>{t(draft ? "save" : "saveNew")}</PendingButton></div>
              </form>
            </details>

            <h3 className="font-semibold">{t("who", { signed: list.filter((p) => p.signatures.length).length, all: list.length })}</h3>
            {list.length ? (
              <ul className="flex flex-col divide-y divide-border">
                {list.map((p) => {
                  const last = p.signatures[0];
                  const current = !!last && (!open || last.version_id === open.id);
                  return (
                    <li key={p.subject_id} className="flex flex-col gap-2 py-3">
                      <p className="font-semibold">{p.name}{p.cvr ? ` · CVR ${p.cvr}` : ""}</p>
                      {p.address ? <p className="text-sm">{p.address}</p> : null}
                      <p className={`text-sm ${current ? "text-success" : p.required && !last ? "font-semibold text-danger" : ""}`}>
                        {last
                          ? `${t("signed", { name: last.signer_name, date: date.format(new Date(last.signed_at)), version: last.version })}${current ? "" : ` · ${t("oldVersion")}`}`
                          : t(p.required ? "blocked" : "reminded")}
                      </p>
                      {p.signatures.map((s) => (
                        <a key={s.id} href={`/api/contracts/pdf?id=${s.id}`} className={LINK}>{t("signedPdf", { version: s.version })}</a>
                      ))}
                      <p className="text-sm text-muted">
                        {p.checked_at ? t("checked", { date: date.format(new Date(p.checked_at)) }) : t("notChecked")}{p.check_note ? ` · ${p.check_note}` : ""}
                      </p>
                      {p.checked_at ? null : (
                        <form action={adminContractAction} className="flex flex-wrap items-end gap-3">
                          {hidden("check", kind, p.subject_id)}
                          {kind === "kiosk" ? (
                            <>
                              <label className={LABEL}>{t("company")}<input name="company" required minLength={2} maxLength={200} className={INPUT} /></label>
                              <label className={LABEL}>CVR<input name="cvr" required inputMode="numeric" pattern="\d{8}" maxLength={8} className={INPUT} /></label>
                            </>
                          ) : null}
                          <label className={LABEL}>{t("note")}<input name="note" maxLength={300} className={INPUT} /></label>
                          <PendingButton className="btn-outline" pendingLabel={t("working")}>{t(kind === "technician" ? "checkId" : "checkCvr")}</PendingButton>
                        </form>
                      )}
                      {p.checked_at && !last ? (
                        <form action={adminContractAction}>
                          {hidden("uncheck", kind, p.subject_id)}
                          <PendingButton className={`${LINK} text-sm`} pendingLabel={t("working")}>{t("uncheck")}</PendingButton>
                        </form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-muted">{t("nobody")}</p>}
          </section>
        );
      })}
    </>
  );
}
