"use client";

import { useActionState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import { type AddressState, addAddress } from "@/lib/addresses/actions";
import type { AddressField } from "@/lib/addresses/validation";

const INPUT =
  "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger";

export default function AddressForm() {
  const t = useTranslations("Addresses");
  const locale = useLocale();
  const [state, action] = useActionState(addAddress, { status: "idle" } as AddressState);
  const ref = useRef<HTMLFormElement>(null);
  const v = state.values;
  const fe = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.status === "idle") return;
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);

  const field = (f: AddressField, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`address-${f}`} className="text-sm font-semibold">{label}</label>
      <input id={`address-${f}`} name={f} defaultValue={v?.[f] ?? ""} className={INPUT}
        aria-invalid={fe[f] ? true : undefined} aria-describedby={fe[f] ? `address-${f}-error` : undefined} {...props} />
      {fe[f] ? <p id={`address-${f}-error`} className="text-sm text-danger">{t(`errors.${fe[f]}`)}</p> : null}
    </div>
  );

  return (
    <form ref={ref} action={action} noValidate key={state.status === "idle" ? "init" : JSON.stringify(v)}
      className="flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5" aria-labelledby="add-address-heading">
      <h2 id="add-address-heading" className="text-lg font-semibold">{t("addHeading")}</h2>
      <input type="hidden" name="locale" value={locale} />
      {state.status === "error" ? <FormMessage tone="error">{t(`formErrors.${state.error ?? "generic"}`)}</FormMessage> : null}
      {field("label", t("label"), { maxLength: 60, placeholder: t("labelPlaceholder") })}
      {field("street", t("street"), { maxLength: 200, autoComplete: "street-address", required: true })}
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        {field("postcode", t("postcode"), { inputMode: "numeric", autoComplete: "postal-code", maxLength: 4, required: true })}
        {field("city", t("city"), { maxLength: 100, autoComplete: "address-level2", required: true })}
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name="isDefault" defaultChecked={v?.isDefault ?? false} className="h-5 w-5" />
        <span>{t("makeDefault")}</span>
      </label>
      <div>
        <SubmitButton pendingLabel={t("saving")}>{t("save")}</SubmitButton>
      </div>
    </form>
  );
}
