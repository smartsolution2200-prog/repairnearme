"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import { type BookingState, createBooking } from "@/lib/jobs/actions";
import type { BookingField, ServiceType } from "@/lib/jobs/status";

type Item = { slug: string; name: string; price?: string };
type ShopModel = { slug: string; name: string; brand: string; prices: { category: string; variant: string; price: string }[] };
type Props = {
  partnerId: string;
  categories: Item[];
  brands: Item[];
  /** Models the shop lists prices for. */
  models: ShopModel[];
  serviceTypes: ServiceType[];
  initial: { category: string; model: string; variant: string; contactName: string; contactPhone: string };
  /** Earliest allowed datetime-local value, in Copenhagen time. */
  minTime: string;
};

const INPUT =
  "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger";
const CARD = "flex flex-col gap-4 rounded-card border border-border bg-card p-5";

export default function BookingForm({ partnerId, categories, brands, models, serviceTypes, initial, minTime }: Props) {
  const t = useTranslations("Booking");
  const locale = useLocale();
  const [state, action] = useActionState(createBooking, { status: "idle" } as BookingState);
  const ref = useRef<HTMLFormElement>(null);
  const v = state.values;
  const [type, setType] = useState<string>(v?.serviceType || serviceTypes[0]);
  const fe = state.fieldErrors ?? {};
  const [category, setCategory] = useState<string>(v?.category || initial.category);
  const [modelText, setModelText] = useState<string>(v?.deviceModel ?? initial.model);
  const [variant, setVariant] = useState<string>(v?.variant ?? initial.variant);
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
  const model = models.find((m) => norm(m.name) === norm(modelText));
  const options = model ? model.prices.filter((p) => p.category === category) : [];
  const chosen = options.find((o) => o.variant === variant) ?? (options.length === 1 ? options[0] : undefined);

  useEffect(() => {
    if (state.status === "idle") return;
    const bad = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) bad.focus();
    else ref.current?.querySelector<HTMLElement>('[role="alert"]')?.scrollIntoView({ block: "nearest" });
  }, [state]);

  const err = (f: BookingField) =>
    fe[f] ? (
      <p id={`${f}-error`} className="text-sm text-danger">
        {t(`fieldErrors.${fe[f]}`)}
      </p>
    ) : null;
  const a11y = (f: BookingField, hint?: string) => ({
    "aria-invalid": fe[f] ? true : undefined,
    "aria-describedby": [hint, fe[f] ? `${f}-error` : null].filter(Boolean).join(" ") || undefined,
  });
  const key = state.status === "idle" ? "init" : JSON.stringify(v);
  const needsAddress = type === "pickup" || type === "home_visit";

  return (
    <form ref={ref} action={action} noValidate className="flex flex-col gap-6" key={key}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="partnerId" value={partnerId} />
      {state.status === "error" ? <FormMessage tone="error">{t(`errors.${state.error ?? "generic"}`)}</FormMessage> : null}

      <fieldset className={CARD}>
        <legend className="px-1 text-lg font-semibold">{t("deviceHeading")}</legend>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="category" className="text-sm font-semibold">{t("category")}</label>
          <select id="category" name="category" value={category} onChange={(e) => setCategory(e.target.value)} className={INPUT} {...a11y("category")}>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.price ? `${c.name} (${c.price})` : c.name}
              </option>
            ))}
          </select>
          {err("category")}
        </div>
        {model ? null : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="brand" className="text-sm font-semibold">{t("brand")}</label>
          <select id="brand" name="brand" defaultValue={v?.brand ?? ""} className={INPUT} {...a11y("brand")}>
            <option value="">{t("brandOther")}</option>
            {brands.map((b) => (
              <option key={b.slug} value={b.slug}>{b.name}</option>
            ))}
          </select>
          {err("brand")}
        </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="deviceModel" className="text-sm font-semibold">{t("deviceModel")}</label>
          <input id="deviceModel" name="deviceModel" maxLength={100} placeholder={t("deviceModelPlaceholder")}
            value={modelText} onChange={(e) => setModelText(e.target.value)} autoComplete="off"
            list={models.length ? "shop-models" : undefined} className={INPUT} {...a11y("deviceModel")} />
          {models.length ? (
            <datalist id="shop-models">
              {models.map((m) => <option key={m.slug} value={m.name} />)}
            </datalist>
          ) : null}
          {err("deviceModel")}
        </div>
        {model && options.length ? (
          <fieldset className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">{t("modelPriceHeading", { model: model.name })}</legend>
            <input type="hidden" name="modelSlug" value={chosen ? model.slug : ""} />
            {options.map((o) => (
              <label key={o.variant} className="inline-flex min-h-11 items-center justify-between gap-3">
                <span className="inline-flex items-center gap-3">
                  <input type="radio" name="variant" value={o.variant} checked={chosen?.variant === o.variant}
                    onChange={() => setVariant(o.variant)} className="h-5 w-5 accent-[var(--primary)]" />
                  {o.variant || t("standardOption")}
                </span>
                <span className="font-semibold">{o.price}</span>
              </label>
            ))}
            <p className="text-sm text-muted">{t("modelPriceHint")}</p>
          </fieldset>
        ) : model ? (
          <p className="text-sm text-muted">{t("modelNoPrices")}</p>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="problem" className="text-sm font-semibold">{t("problem")}</label>
          <textarea id="problem" name="problem" rows={4} maxLength={2000} defaultValue={v?.problem ?? ""}
            className={`${INPUT} py-2`} {...a11y("problem", "problem-hint")} />
          <p id="problem-hint" className="text-sm text-muted">{t("problemHint")}</p>
          {err("problem")}
        </div>
      </fieldset>

      <fieldset className={CARD} aria-describedby={fe.serviceType ? "serviceType-error" : undefined}>
        <legend className="px-1 text-lg font-semibold">{t("serviceHeading")}</legend>
        <div className="flex flex-col gap-2">
          {serviceTypes.map((s) => (
            <label key={s} className="inline-flex min-h-11 items-center gap-3">
              <input type="radio" name="serviceType" value={s} checked={type === s} onChange={() => setType(s)}
                className="h-5 w-5 accent-[var(--primary)]" />
              <span>
                <span className="font-semibold">{t(`serviceTypes.${s}`)}</span>
                <span className="block text-sm text-muted">{t(`serviceHints.${s}`)}</span>
              </span>
            </label>
          ))}
        </div>
        {err("serviceType")}
        {needsAddress ? (
          <div className="flex flex-col gap-4 border-t border-border pt-4">
            <p className="text-sm text-muted">{t(type === "pickup" ? "addressPickup" : "addressVisit")}</p>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="street" className="text-sm font-semibold">{t("street")}</label>
              <input id="street" name="street" autoComplete="street-address" maxLength={200} defaultValue={v?.street ?? ""}
                className={INPUT} {...a11y("street")} />
              {err("street")}
            </div>
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="postcode" className="text-sm font-semibold">{t("postcode")}</label>
                <input id="postcode" name="postcode" inputMode="numeric" autoComplete="postal-code" maxLength={4}
                  defaultValue={v?.postcode ?? ""} className={INPUT} {...a11y("postcode")} />
                {err("postcode")}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="city" className="text-sm font-semibold">{t("city")}</label>
                <input id="city" name="city" autoComplete="address-level2" maxLength={100} defaultValue={v?.city ?? ""}
                  className={INPUT} {...a11y("city")} />
                {err("city")}
              </div>
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="preferredTime" className="text-sm font-semibold">{t("preferredTime")}</label>
          <input id="preferredTime" name="preferredTime" type="datetime-local" min={minTime} step={900}
            defaultValue={v?.preferredTime ?? ""} className={INPUT} {...a11y("preferredTime", "preferredTime-hint")} />
          <p id="preferredTime-hint" className="text-sm text-muted">{t("preferredTimeHint")}</p>
          {err("preferredTime")}
        </div>
      </fieldset>

      <fieldset className={CARD}>
        <legend className="px-1 text-lg font-semibold">{t("contactHeading")}</legend>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="contactName" className="text-sm font-semibold">{t("contactName")}</label>
          <input id="contactName" name="contactName" autoComplete="name" maxLength={200}
            defaultValue={v?.contactName ?? initial.contactName} className={INPUT} {...a11y("contactName")} />
          {err("contactName")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="contactPhone" className="text-sm font-semibold">{t("contactPhone")}</label>
          <input id="contactPhone" name="contactPhone" type="tel" autoComplete="tel" maxLength={32}
            defaultValue={v?.contactPhone ?? initial.contactPhone} className={INPUT} {...a11y("contactPhone", "contactPhone-hint")} />
          <p id="contactPhone-hint" className="text-sm text-muted">{t("contactPhoneHint")}</p>
          {err("contactPhone")}
        </div>
      </fieldset>

      <p className="rounded-card border border-border p-4 text-sm">{t("paymentNote")}</p>
      <div>
        <SubmitButton pendingLabel={t("sending")}>{t("submit")}</SubmitButton>
      </div>
    </form>
  );
}
