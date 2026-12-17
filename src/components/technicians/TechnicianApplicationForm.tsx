"use client";

import { useActionState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { type TechApplyState, submitTechnicianApplication } from "@/lib/technicians/actions";
import { TRANSPORTS, type TechField } from "@/lib/technicians/validation";
import { Field, FormMessage, SubmitButton } from "@/components/auth/FormParts";

type Item = { slug: string; name: string };
const initial: TechApplyState = { status: "idle" };
const BOX = "flex flex-col gap-4 rounded-card border border-border bg-background p-5 shadow-[0_1px_2px_rgba(45,42,42,0.05)]";
const CHECK = "h-5 w-5 shrink-0 accent-[var(--primary)]";

type Def = { name: TechField & string; type?: string; inputMode?: "numeric" | "tel" | "email"; autoComplete?: string; maxLength: number; optional?: boolean };
const GROUPS: { key: "contact" | "references"; fields: Def[] }[] = [
  { key: "contact", fields: [
    { name: "fullName", autoComplete: "name", maxLength: 120 },
    { name: "phone", type: "tel", inputMode: "tel", autoComplete: "tel", maxLength: 20 },
    { name: "email", type: "email", inputMode: "email", autoComplete: "email", maxLength: 254 },
    { name: "area", maxLength: 200 },
    { name: "cvr", inputMode: "numeric", maxLength: 11, optional: true },
  ] },
  { key: "references", fields: [
    { name: "ref1Name", maxLength: 120 },
    { name: "ref1Phone", type: "tel", inputMode: "tel", maxLength: 20 },
    { name: "ref2Name", maxLength: 120 },
    { name: "ref2Phone", type: "tel", inputMode: "tel", maxLength: 20 },
  ] },
];

export default function TechnicianApplicationForm({ deviceTypes, repairTypes, email }: { deviceTypes: Item[]; repairTypes: Item[]; email: string }) {
  const t = useTranslations("TechnicianApply");
  const locale = useLocale();
  const [state, action] = useActionState(submitTechnicianApplication, initial);
  const v = state.values;
  const fe = state.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);
  const err = (f: TechField) => (fe[f] ? <p id={`${f}-error`} className="text-sm text-danger">{t(`fieldErrors.${f}.${fe[f]}`)}</p> : null);

  useEffect(() => {
    if (state.status !== "error") return;
    const form = formRef.current;
    const field = form?.querySelector<HTMLElement>('[aria-invalid="true"], fieldset[data-invalid="true"] input');
    if (field) field.focus();
    else form?.querySelector<HTMLElement>('[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [state]);

  const multi = (name: "deviceTypes" | "repairTypes", items: Item[]) => (
    <fieldset className={BOX} data-invalid={fe[name] ? "true" : undefined} aria-describedby={fe[name] ? `${name}-error` : `${name}-hint`}>
      <legend className="px-1 text-lg font-semibold">{t(`groups.${name}`)}</legend>
      <p id={`${name}-hint`} className="text-sm text-muted">{t(`hints.${name}`)}</p>
      <div className="grid gap-1 sm:grid-cols-2">
        {items.map((i) => (
          <label key={i.slug} className="inline-flex min-h-11 items-center gap-3">
            <input type="checkbox" name={name} value={i.slug} defaultChecked={v?.[name].includes(i.slug)} className={CHECK} />
            <span className="min-w-0 break-words">{i.name}</span>
          </label>
        ))}
      </div>
      {err(name)}
    </fieldset>
  );

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-8" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.status === "error" ? (
        <FormMessage tone="error">{state.error ? t(`errors.${state.error}`) : t("errors.fixFields")}</FormMessage>
      ) : null}

      {GROUPS.map((g) => (
        <fieldset key={g.key} className={BOX}>
          <legend className="px-1 text-lg font-semibold">{t(`groups.${g.key}`)}</legend>
          {g.key === "references" ? <p className="text-sm text-muted">{t("hints.references")}</p> : null}
          {g.fields.map((f) => (
            <div key={f.name} className="flex flex-col gap-1">
              <Field
                id={f.name}
                label={f.optional ? `${t(`fields.${f.name}`)} (${t("optional")})` : t(`fields.${f.name}`)}
                type={f.type ?? "text"}
                inputMode={f.inputMode}
                autoComplete={f.autoComplete}
                maxLength={f.maxLength}
                required={!f.optional}
                defaultValue={(v?.[f.name as keyof typeof v] as string | undefined) ?? (f.name === "email" ? email : "")}
                hint={t.has(`hints.${f.name}`) ? t(`hints.${f.name}`) : undefined}
                errorId={fe[f.name] ? `${f.name}-error` : undefined}
              />
              {err(f.name)}
            </div>
          ))}
        </fieldset>
      ))}

      {multi("deviceTypes", deviceTypes)}
      {multi("repairTypes", repairTypes)}

      <fieldset className={BOX}>
        <legend className="px-1 text-lg font-semibold">{t("groups.experience")}</legend>
        <div className="flex flex-col gap-1">
          <Field id="yearsExperience" label={t("fields.yearsExperience")} type="number" inputMode="numeric" min={0} max={60}
            required defaultValue={v?.yearsExperience ?? ""} errorId={fe.yearsExperience ? "yearsExperience-error" : undefined} />
          {err("yearsExperience")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="experience" className="text-sm font-semibold">{t("fields.experience")}</label>
          <p id="experience-hint" className="text-sm text-muted">{t("hints.experience")}</p>
          <textarea id="experience" name="experience" rows={5} maxLength={2000} required defaultValue={v?.experience ?? ""}
            aria-invalid={fe.experience ? true : undefined}
            aria-describedby={fe.experience ? "experience-hint experience-error" : "experience-hint"}
            className="rounded-lg border border-muted bg-background px-3 py-2 text-base aria-invalid:border-danger" />
          {err("experience")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="files" className="text-sm font-semibold">{t("fields.files")} ({t("optional")})</label>
          <p id="files-hint" className="text-sm text-muted">{t("hints.files")}</p>
          <input id="files" name="files" type="file" multiple accept="application/pdf,image/jpeg,image/png"
            aria-invalid={fe.files ? true : undefined}
            aria-describedby={fe.files ? "files-hint files-error" : "files-hint"}
            className="min-h-11 rounded-lg border border-muted bg-background px-3 py-2 text-base file:mr-3 file:rounded-full file:border-0 file:bg-card file:px-3 file:py-1 file:font-semibold" />
          {err("files")}
        </div>
      </fieldset>

      <fieldset className={BOX}>
        <legend className="px-1 text-lg font-semibold">{t("groups.equipment")}</legend>
        <fieldset data-invalid={fe.ownTools ? "true" : undefined} aria-describedby={fe.ownTools ? "ownTools-error" : undefined} className="flex flex-col gap-1">
          <legend className="text-sm font-semibold">{t("fields.ownTools")}</legend>
          <div className="flex flex-wrap gap-x-6">
            {(["yes", "no"] as const).map((o) => (
              <label key={o} className="inline-flex min-h-11 items-center gap-3">
                <input type="radio" name="ownTools" value={o} defaultChecked={v?.ownTools === o} className={CHECK} />
                {t(`ownTools.${o}`)}
              </label>
            ))}
          </div>
          {err("ownTools")}
        </fieldset>
        <fieldset data-invalid={fe.transport ? "true" : undefined} aria-describedby={fe.transport ? "transport-error" : undefined} className="flex flex-col gap-1">
          <legend className="text-sm font-semibold">{t("fields.transport")}</legend>
          <div className="flex flex-wrap gap-x-6">
            {TRANSPORTS.map((o) => (
              <label key={o} className="inline-flex min-h-11 items-center gap-3">
                <input type="radio" name="transport" value={o} defaultChecked={v?.transport === o} className={CHECK} />
                {t(`transport.${o}`)}
              </label>
            ))}
          </div>
          {err("transport")}
        </fieldset>
      </fieldset>

      <fieldset className={BOX}>
        <legend className="px-1 text-lg font-semibold">{t("groups.consent")}</legend>
        {(["consentRecord", "consentTest", "consentGdpr"] as const).map((c) => (
          <div key={c} className="flex flex-col gap-1">
            <label className="flex min-h-11 items-start gap-3">
              <input type="checkbox" name={c} defaultChecked={v?.[c]} className={`${CHECK} mt-0.5`}
                aria-invalid={fe[c] ? true : undefined} aria-describedby={fe[c] ? `${c}-error` : undefined} />
              <span>{t(`consent.${c}`)}</span>
            </label>
            {err(c)}
          </div>
        ))}
        <p className="text-sm text-muted">
          {t("privacyText")}{" "}
          <Link href="/privacy" className="font-semibold text-primary underline">{t("privacyLink")}</Link>
        </p>
      </fieldset>

      <p className="text-sm text-muted">{t("review")}</p>
      <SubmitButton pendingLabel={t("pending")}>{t("submit")}</SubmitButton>
    </form>
  );
}
