"use client";

import { useActionState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Field, FormMessage, SubmitButton } from "@/components/auth/FormParts";
import {
  type AddressState,
  type HoursState,
  type ProfileState,
  saveAddress,
  saveHours,
  saveProfile,
} from "@/lib/partners/settings-actions";
import type { AddressValues, DayHours, ProfileValues } from "@/lib/partners/settings";

type Props = {
  partnerId: string;
  canEdit: boolean;
  profile: ProfileValues;
  address: AddressValues;
  hours: DayHours[];
  /** False while the hours shown are only a suggestion, not saved yet. */
  hoursSaved: boolean;
  radii: readonly number[];
};

const SERVICES = [
  ["offersDropoff", "dropoff"],
  ["offersPickup", "pickup"],
  ["offersHomeVisit", "homeVisit"],
] as const;

const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";

/** After a failed save, focus the first field to fix; after a save, the message. */
function useFocusResult(state: { status: string }) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "idle") return;
    const form = ref.current;
    const target =
      (state.status === "error" && form?.querySelector<HTMLElement>('[aria-invalid="true"]')) ||
      form?.querySelector<HTMLElement>('[role="alert"], [role="status"]');
    if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") target.focus();
    else target?.scrollIntoView({ block: "nearest" });
  }, [state]);
  return ref;
}

function Result({ state }: { state: { status: string; error?: string } }) {
  const t = useTranslations("Partners.settings");
  if (state.status === "saved") return <FormMessage tone="success">{t("saved")}</FormMessage>;
  if (state.status === "error") return <FormMessage tone="error">{t(`errors.${state.error ?? "generic"}`)}</FormMessage>;
  return null;
}

function Hidden({ partnerId }: { partnerId: string }) {
  const locale = useLocale();
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="partnerId" value={partnerId} />
    </>
  );
}

export default function SettingsForms(props: Props) {
  return (
    <div className="flex flex-col gap-8">
      <ProfileForm {...props} />
      <AddressForm {...props} />
      <HoursForm {...props} />
    </div>
  );
}

function ProfileForm({ partnerId, canEdit, profile }: Props) {
  const t = useTranslations("Partners.settings");
  const ta = useTranslations("Partners.apply");
  const [state, action] = useActionState(saveProfile, { status: "idle" } as ProfileState);
  const ref = useFocusResult(state);
  const v = state.values ?? profile;
  const fe = state.fieldErrors ?? {};
  const err = (f: keyof typeof fe) =>
    fe[f] ? (
      <p id={`${f}-error`} className="text-sm text-danger">
        {t(`fieldErrors.${fe[f]}`)}
      </p>
    ) : null;
  const fields = [
    { name: "displayName", maxLength: 120 },
    { name: "email", type: "email", inputMode: "email", autoComplete: "email", maxLength: 254 },
    { name: "phone", type: "tel", inputMode: "tel", autoComplete: "tel", optional: true, maxLength: 32 },
    { name: "website", type: "url", inputMode: "url", optional: true, maxLength: 300 },
  ] as const;

  return (
    <form ref={ref} action={action} noValidate aria-labelledby="profile-heading">
      <Hidden partnerId={partnerId} />
      <fieldset disabled={!canEdit} className={CARD}>
        <h2 id="profile-heading" className="text-lg font-semibold">{t("groups.profile")}</h2>
        <Result state={state} />
        {fields.map((f) => (
          <div key={f.name} className="flex flex-col gap-1">
            <Field
              id={f.name}
              label={"optional" in f ? `${ta(`fields.${f.name}`)} (${ta("optional")})` : ta(`fields.${f.name}`)}
              type={"type" in f ? f.type : "text"}
              inputMode={"inputMode" in f ? f.inputMode : undefined}
              autoComplete={"autoComplete" in f ? f.autoComplete : undefined}
              maxLength={f.maxLength}
              required={!("optional" in f)}
              defaultValue={v[f.name]}
              errorId={fe[f.name] ? `${f.name}-error` : undefined}
            />
            {err(f.name)}
          </div>
        ))}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="description" className="text-sm font-semibold">
            {ta("fields.description")} ({ta("optional")})
          </label>
          <textarea
            id="description"
            name="description"
            rows={4}
            maxLength={2000}
            defaultValue={v.description}
            aria-invalid={fe.description ? true : undefined}
            aria-describedby={fe.description ? "description-error" : undefined}
            className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground aria-invalid:border-danger"
          />
          {err("description")}
        </div>
        <fieldset aria-describedby={fe.services ? "services-error" : undefined} className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">{ta("groups.services")}</legend>
          {SERVICES.map(([name, key]) => (
            <label key={name} className="inline-flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                name={name}
                defaultChecked={v[name]}
                className="h-5 w-5 accent-[var(--primary)]"
              />
              {ta(`services.${key}`)}
            </label>
          ))}
          {err("services")}
        </fieldset>
        {canEdit ? <SubmitButton pendingLabel={t("saving")}>{t("save")}</SubmitButton> : null}
      </fieldset>
    </form>
  );
}

function AddressForm({ partnerId, canEdit, address, radii }: Props) {
  const t = useTranslations("Partners.settings");
  const ta = useTranslations("Partners.apply");
  const [state, action] = useActionState(saveAddress, { status: "idle" } as AddressState);
  const ref = useFocusResult(state);
  const v = state.values ?? address;
  const fe = state.fieldErrors ?? {};
  const fields = [
    { name: "street", autoComplete: "address-line1", maxLength: 200 },
    { name: "postcode", inputMode: "numeric", autoComplete: "postal-code", maxLength: 4 },
    { name: "city", autoComplete: "address-level2", maxLength: 100 },
  ] as const;

  return (
    <form ref={ref} action={action} noValidate aria-labelledby="address-heading">
      <Hidden partnerId={partnerId} />
      <fieldset disabled={!canEdit} className={CARD}>
        <h2 id="address-heading" className="text-lg font-semibold">{t("groups.address")}</h2>
        <p className="text-sm text-muted">{t("addressIntro")}</p>
        <Result state={state} />
        {fields.map((f) => (
          <div key={f.name} className="flex flex-col gap-1">
            <Field
              id={f.name}
              label={ta(`fields.${f.name}`)}
              inputMode={"inputMode" in f ? f.inputMode : undefined}
              autoComplete={f.autoComplete}
              maxLength={f.maxLength}
              required
              defaultValue={v[f.name]}
              errorId={fe[f.name] ? `${f.name}-error` : undefined}
            />
            {fe[f.name] ? (
              <p id={`${f.name}-error`} className="text-sm text-danger">
                {f.name === "street" && state.error === "addressNotFound"
                  ? ta("fieldErrors.addressNotFound")
                  : t(`fieldErrors.${fe[f.name]}`)}
              </p>
            ) : null}
          </div>
        ))}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="radiusKm" className="text-sm font-semibold">{t("radiusLabel")}</label>
          <select
            id="radiusKm"
            name="radiusKm"
            defaultValue={String(v.radiusKm ?? radii[1] ?? radii[0])}
            aria-describedby="radiusKm-hint"
            className="min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground"
          >
            {radii.map((r) => (
              <option key={r} value={r}>
                {t("radiusOption", { km: r })}
              </option>
            ))}
          </select>
          <p id="radiusKm-hint" className="text-sm text-muted">{t("radiusHint")}</p>
          {fe.radiusKm ? <p className="text-sm text-danger">{t("fieldErrors.radiusInvalid")}</p> : null}
        </div>
        {canEdit ? <SubmitButton pendingLabel={t("saving")}>{t("save")}</SubmitButton> : null}
      </fieldset>
    </form>
  );
}

function HoursForm({ partnerId, canEdit, hours, hoursSaved }: Props) {
  const t = useTranslations("Partners.settings");
  const [state, action] = useActionState(saveHours, { status: "idle" } as HoursState);
  const ref = useFocusResult(state);
  const days = state.values ?? hours;
  const de = state.dayErrors ?? {};

  return (
    <form ref={ref} action={action} noValidate aria-labelledby="hours-heading">
      <Hidden partnerId={partnerId} />
      <fieldset disabled={!canEdit} className={CARD}>
        <h2 id="hours-heading" className="text-lg font-semibold">{t("groups.hours")}</h2>
        <p className="text-sm text-muted">{t("hoursIntro")}</p>
        {!hoursSaved && state.status !== "saved" ? (
          <p className="text-sm font-semibold">{t("hoursNotSaved")}</p>
        ) : null}
        <Result state={state} />
        <ul className="flex flex-col gap-4">
          {days.map((d) => {
            const day = t(`weekdays.${d.weekday}`);
            const errId = de[d.weekday] ? `day-${d.weekday}-error` : undefined;
            return (
              <li key={d.weekday} className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" id={`day-${d.weekday}`}>{day}</span>
                  <label className="inline-flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name={`closed-${d.weekday}`}
                      defaultChecked={d.closed}
                      className="h-5 w-5 accent-[var(--primary)]"
                    />
                    {t("closed")}
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(["opens", "closes"] as const).map((k) => (
                    <div key={k} className="flex flex-col gap-1">
                      <label htmlFor={`${k}-${d.weekday}`} className="text-sm">
                        {t(k === "opens" ? "opensLabel" : "closesLabel", { day })}
                      </label>
                      <input
                        id={`${k}-${d.weekday}`}
                        name={`${k}-${d.weekday}`}
                        type="time"
                        step={900}
                        defaultValue={(k === "opens" ? d.opensAt : d.closesAt) ?? ""}
                        aria-invalid={errId ? true : undefined}
                        aria-describedby={errId}
                        className="min-h-11 w-full rounded-lg border border-muted bg-background px-2 text-base text-foreground aria-invalid:border-danger"
                      />
                    </div>
                  ))}
                </div>
                {errId ? (
                  <p id={errId} className="text-sm text-danger">{t(`dayErrors.${de[d.weekday]}`)}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {canEdit ? <SubmitButton pendingLabel={t("saving")}>{t("save")}</SubmitButton> : null}
      </fieldset>
    </form>
  );
}
