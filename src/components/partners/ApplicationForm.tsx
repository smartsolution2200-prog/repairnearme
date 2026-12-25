"use client";

import { useActionState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { type ApplicationState, submitApplication } from "@/lib/partners/actions";
import type { ApplicationField } from "@/lib/partners/validation";
import TradePicker, { type TradeGroup } from "./TradePicker";
import { Field, FormMessage, SubmitButton } from "@/components/auth/FormParts";

const initial: ApplicationState = { status: "idle" };

type FieldDef = {
  name: ApplicationField;
  type?: string;
  autoComplete?: string;
  optional?: boolean;
  inputMode?: "numeric" | "tel" | "email" | "url";
  maxLength: number;
};

const GROUPS: { key: "company" | "contact" | "address"; fields: FieldDef[] }[] = [
  {
    key: "company",
    fields: [
      { name: "legalName", autoComplete: "organization", maxLength: 200 },
      { name: "displayName", maxLength: 120 },
      { name: "cvr", inputMode: "numeric", maxLength: 11 },
      { name: "website", type: "url", inputMode: "url", autoComplete: "url", optional: true, maxLength: 300 },
    ],
  },
  {
    key: "contact",
    fields: [
      { name: "contactName", autoComplete: "name", maxLength: 120 },
      { name: "email", type: "email", inputMode: "email", autoComplete: "email", maxLength: 254 },
      { name: "phone", type: "tel", inputMode: "tel", autoComplete: "tel", optional: true, maxLength: 32 },
    ],
  },
  {
    key: "address",
    fields: [
      { name: "street", autoComplete: "address-line1", maxLength: 200 },
      { name: "postcode", inputMode: "numeric", autoComplete: "postal-code", maxLength: 4 },
      { name: "city", autoComplete: "address-level2", maxLength: 100 },
    ],
  },
];

const SERVICES = [
  ["offersDropoff", "dropoff"],
  ["offersPickup", "pickup"],
  ["offersHomeVisit", "homeVisit"],
] as const;

export default function ApplicationForm({ groups, radii }: { groups: TradeGroup[]; radii: readonly number[] }) {
  const t = useTranslations("Partners.apply");
  const locale = useLocale();
  const [state, action] = useActionState(submitApplication, initial);
  const v = state.values;
  const fe = state.fieldErrors ?? {};
  const errId = (f: string) => (fe[f as ApplicationField] ? `${f}-error` : undefined);
  const formRef = useRef<HTMLFormElement>(null);

  // After a failed send, move focus to the first field to fix (keyboard and
  // screen-reader users would otherwise stay on the button).
  useEffect(() => {
    if (state.status !== "error") return;
    const form = formRef.current;
    const field =
      form?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      (state.fieldErrors?.trades ? form?.querySelector<HTMLElement>("#trades summary") : null) ??
      (state.fieldErrors?.services ? form?.querySelector<HTMLElement>('input[type="checkbox"]') : null);
    if (field) field.focus();
    else form?.querySelector<HTMLElement>('[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-8" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.status === "error" ? (
        <FormMessage tone="error">
          {state.error ? t(`errors.${state.error}`) : t("errors.fixFields")}
        </FormMessage>
      ) : null}

      {GROUPS.map((g) => (
        <fieldset key={g.key} className="flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
          <legend className="px-1 text-lg font-semibold">{t(`groups.${g.key}`)}</legend>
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
                defaultValue={v?.[f.name] ?? ""}
                hint={t.has(`hints.${f.name}`) ? t(`hints.${f.name}`) : undefined}
                errorId={errId(f.name)}
              />
              {fe[f.name] ? (
                <p id={`${f.name}-error`} className="text-sm text-danger">
                  {f.name === "street" && state.error === "addressNotFound"
                    ? t("fieldErrors.addressNotFound")
                    : t(`fieldErrors.${fe[f.name]}`)}
                </p>
              ) : null}
            </div>
          ))}
          {g.key === "company" ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="description" className="text-sm font-semibold">
                {t("fields.description")} ({t("optional")})
              </label>
              <textarea
                id="description"
                name="description"
                rows={4}
                maxLength={2000}
                defaultValue={v?.description ?? ""}
                aria-invalid={fe.description ? true : undefined}
                aria-describedby={fe.description ? "description-error" : undefined}
                className="rounded-lg border border-muted bg-background px-3 py-2 text-base"
              />
              {fe.description ? (
                <p id="description-error" className="text-sm text-danger">
                  {t(`fieldErrors.${fe.description}`)}
                </p>
              ) : null}
            </div>
          ) : null}
        </fieldset>
      ))}

      <fieldset id="trades" aria-describedby={fe.trades ? "trades-error" : "trades-hint"}
        className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
        <legend className="px-1 text-lg font-semibold">{t("trades.heading")}</legend>
        <p id="trades-hint" className="text-sm text-muted">{t("trades.hint")}</p>
        <TradePicker groups={groups} chosen={v?.trades ?? []} />
        {fe.trades ? <p id="trades-error" className="text-sm text-danger">{t("fieldErrors.tradesRequired")}</p> : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="radiusKm" className="text-sm font-semibold">{t("trades.radius")}</label>
          <select id="radiusKm" name="radiusKm" defaultValue={String(v?.radiusKm || 25)} className="field max-w-60">
            {radii.map((r) => <option key={r} value={r}>{t("trades.radiusOption", { km: r })}</option>)}
          </select>
        </div>
      </fieldset>

      <fieldset
        className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5"
        aria-describedby={fe.services ? "services-error" : "services-hint"}
      >
        <legend className="px-1 text-lg font-semibold">{t("groups.services")}</legend>
        <p id="services-hint" className="text-sm text-muted">{t("hints.services")}</p>
        {SERVICES.map(([name, key]) => (
          <label key={name} className="inline-flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name={name}
              defaultChecked={v ? v[name] : false}
              className="h-5 w-5 accent-[var(--primary)]"
            />
            {t(`services.${key}`)}
          </label>
        ))}
        {fe.services ? (
          <p id="services-error" className="text-sm text-danger">
            {t("fieldErrors.servicesRequired")}
          </p>
        ) : null}
      </fieldset>

      <p className="text-sm text-muted">{t("review")}</p>
      <SubmitButton pendingLabel={t("pending")}>{t("submit")}</SubmitButton>
    </form>
  );
}
