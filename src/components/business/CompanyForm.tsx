"use client";

import { useActionState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import { type CompanyState, saveCompany } from "@/lib/business/actions";
import type { CompanyField, CompanyInput } from "@/lib/business/validation";

const INPUT =
  "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger";

/** Registers a new company, or edits one when `company` is given. */
export default function CompanyForm({ company }: { company?: CompanyInput & { id: string } }) {
  const t = useTranslations("Business");
  const locale = useLocale();
  const [state, action] = useActionState(saveCompany, { status: "idle" } as CompanyState);
  const ref = useRef<HTMLFormElement>(null);
  const v = state.values ?? company;
  const fe = state.fieldErrors ?? {};
  const edit = Boolean(company);

  useEffect(() => {
    if (state.status === "idle") return;
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);

  const field = (f: CompanyField, props: React.InputHTMLAttributes<HTMLInputElement>, hint?: string) => {
    const ids = [hint ? `company-${f}-hint` : null, fe[f] ? `company-${f}-error` : null].filter(Boolean).join(" ");
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`company-${f}`} className="text-sm font-semibold">{t(`fields.${f}`)}</label>
        <input id={`company-${f}`} name={f} defaultValue={v?.[f] ?? ""} className={INPUT}
          aria-invalid={fe[f] ? true : undefined} aria-describedby={ids || undefined} {...props} />
        {hint ? <p id={`company-${f}-hint`} className="text-sm text-muted">{hint}</p> : null}
        {fe[f] ? <p id={`company-${f}-error`} className="text-sm text-danger">{t(`errors.${fe[f]}`)}</p> : null}
      </div>
    );
  };

  return (
    <form ref={ref} action={action} noValidate key={state.status === "idle" ? "init" : JSON.stringify(state.values)}
      className="flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5" aria-labelledby="company-form-heading">
      <h2 id="company-form-heading" className="text-lg font-semibold">{t(edit ? "editHeading" : "registerHeading")}</h2>
      <input type="hidden" name="locale" value={locale} />
      {company ? <input type="hidden" name="businessId" value={company.id} /> : null}
      {state.status === "error" ? <FormMessage tone="error">{t(`formErrors.${state.error ?? "generic"}`)}</FormMessage> : null}
      {field("name", { maxLength: 200, autoComplete: "organization", required: true })}
      {field("cvr", { inputMode: "numeric", maxLength: 11, required: true }, t("cvrHint"))}
      {field("street", { maxLength: 200, autoComplete: "street-address", required: true })}
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        {field("postcode", { inputMode: "numeric", autoComplete: "postal-code", maxLength: 4, required: true })}
        {field("city", { maxLength: 100, autoComplete: "address-level2", required: true })}
      </div>
      {field("invoiceEmail", { type: "email", maxLength: 254, autoComplete: "email", required: true }, t("invoiceEmailHint"))}
      <div>
        <SubmitButton pendingLabel={t("saving")}>{t(edit ? "save" : "register")}</SubmitButton>
      </div>
    </form>
  );
}
