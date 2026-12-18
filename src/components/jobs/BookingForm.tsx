"use client";

import { type ReactNode, useActionState, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import { type BookingState, createBooking } from "@/lib/jobs/actions";
import { type BookingField, type ServiceType, type ShopHours, openAt } from "@/lib/jobs/status";
import type { KioskChoice } from "@/lib/kiosk/load";
import { type SavedAddress, addressLine } from "@/lib/addresses/validation";

type Item = { slug: string; name: string; price?: string };
type ShopModel = { slug: string; name: string; brand: string; prices: { category: string; variant: string; price: string }[] };
type Props = {
  partnerId: string;
  categories: Item[];
  brands: Item[];
  /** Models the shop lists prices for. */
  models: ShopModel[];
  serviceTypes: ServiceType[];
  /** Starting values; a rebooking fills in the device, service and address from an earlier booking, a price list link the model and option. */
  initial: {
    category: string;
    contactName: string;
    contactPhone: string;
    model?: string;
    variant?: string;
    brand?: string;
    deviceModel?: string;
    serviceType?: ServiceType;
    street?: string;
    postcode?: string;
    city?: string;
  };
  /** Earliest allowed datetime-local value, in Copenhagen time. */
  minTime: string;
  /** The shop's weekly opening hours, for a warning on the preferred time. */
  hours: ShopHours[];
  /** The customer's saved addresses, offered for pickup and home visits. */
  savedAddresses?: SavedAddress[];
  /** Companies the customer belongs to; the booking can be made for one of them. */
  companies?: { id: string; name: string }[];
  /** Active devices of those companies, to pick the one being repaired. */
  devices?: { id: string; businessId: string; label: string; brand: string | null; deviceModel: string | null }[];
  /** The shop takes MobilePay, so a fixed-price repair can be paid at checkout. */
  payOnline?: boolean;
  /** Kiosks where the device can be dropped off for this shop. */
  kiosks?: KioskChoice[];
  /** Who the customer's agreement is with, shown above the button. */
  agreement: ReactNode;
};

const INPUT =
  "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger";
const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";

export default function BookingForm({ partnerId, categories, brands, models, serviceTypes, initial, minTime, hours, savedAddresses = [], companies = [], devices = [], payOnline = false, kiosks = [], agreement }: Props) {
  const t = useTranslations("Booking");
  const locale = useLocale();
  const [state, action] = useActionState(createBooking, { status: "idle" } as BookingState);
  const ref = useRef<HTMLFormElement>(null);
  const v = state.values;
  const [type, setType] = useState<string>(v?.serviceType || initial.serviceType || serviceTypes[0]);
  const fe = state.fieldErrors ?? {};
  const [company, setCompany] = useState<string>(state.businessId ?? "");
  const companyDevices = devices.filter((d) => d.businessId === company);
  const [when, setWhen] = useState<string>(v?.preferredTime ?? "");
  const open = openAt(when, hours);
  const day = open === "outside" ? hours.find((h) => h.weekday === isoWeekday(when)) : undefined;
  const [category, setCategory] = useState<string>(v?.category || initial.category);
  const [modelText, setModelText] = useState<string>(v?.deviceModel ?? (initial.model || initial.deviceModel || ""));
  const [variant, setVariant] = useState<string>(v?.variant ?? initial.variant ?? "");
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
  const model = models.find((m) => norm(m.name) === norm(modelText));
  const options = model ? model.prices.filter((p) => p.category === category) : [];
  const chosen = options.find((o) => o.variant === variant) ?? (options.length === 1 ? options[0] : undefined);
  // A fixed price comes from the shop's model price list; anything else is priced after a check.
  const fixed = !!(model && chosen);
  const [payment, setPayment] = useState<string>(state.payment ?? (payOnline ? "mobilepay" : "later"));
  const payNow = fixed && payOnline && (payment === "mobilepay" || payment === "card");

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
  const [point, setPoint] = useState<string>("");
  const atKiosk = type === "dropoff" && point !== "";
  const needsAddress = type === "pickup" || type === "home_visit";

  return (
    <form ref={ref} action={action} noValidate className="flex flex-col gap-6" key={key}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="partnerId" value={partnerId} />
      {companies.length ? (
        <fieldset className={CARD}>
          <legend className="px-1 text-lg font-semibold">{t("bookFor")}</legend>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="businessId" className="text-sm font-semibold">{t("bookForLabel")}</label>
            <select id="businessId" name="businessId" value={company} onChange={(e) => setCompany(e.target.value)}
              className={INPUT} aria-describedby="businessId-hint">
              <option value="">{t("bookForMyself")}</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p id="businessId-hint" className="text-sm text-muted">{t("bookForHint")}</p>
          </div>
          {companyDevices.length ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="businessDeviceId" className="text-sm font-semibold">{t("companyDevice")}</label>
              <select id="businessDeviceId" name="businessDeviceId" defaultValue={state.businessDeviceId ?? ""} key={company}
                className={INPUT} aria-describedby="businessDeviceId-hint"
                onChange={(e) => {
                  const d = companyDevices.find((x) => x.id === e.target.value);
                  const form = ref.current;
                  if (!d || !form) return;
                  const brand = form.elements.namedItem("brand");
                  if (brand instanceof HTMLSelectElement && d.brand && brands.some((b) => b.slug === d.brand)) brand.value = d.brand;
                  if (d.deviceModel) setModelText(d.deviceModel);
                }}>
                <option value="">{t("companyDeviceNone")}</option>
                {companyDevices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
              <p id="businessDeviceId-hint" className="text-sm text-muted">{t("companyDeviceHint")}</p>
            </div>
          ) : null}
        </fieldset>
      ) : null}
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
          <select id="brand" name="brand" defaultValue={v?.brand ?? initial.brand ?? ""} className={INPUT} {...a11y("brand")}>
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
        {type === "dropoff" && kiosks.length ? (
          <fieldset className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">{t("dropWhere")}</legend>
            {[null, ...kiosks].map((k) => (
              <label key={k?.id ?? "shop"} className="inline-flex min-h-11 items-center gap-3">
                <input type="radio" name="kioskId" value={k?.id ?? ""} checked={point === (k?.id ?? "")} onChange={() => setPoint(k?.id ?? "")}
                  className="h-5 w-5 shrink-0 accent-[var(--primary)]" />
                <span>
                  <span className="font-semibold">{k ? t("dropKiosk", { name: k.name }) : t("dropShop")}</span>
                  {k ? <span className="block text-sm text-muted">{[`${k.street}, ${k.postcode} ${k.city}`, k.hours_note].filter(Boolean).join(" · ")}</span> : null}
                </span>
              </label>
            ))}
            {atKiosk ? <p className="text-sm">{t("dropKioskHelp")}</p> : null}
          </fieldset>
        ) : null}
        {needsAddress ? (
          <div className="flex flex-col gap-4 border-t border-border pt-4">
            <p className="text-sm text-muted">{t(type === "pickup" ? "addressPickup" : "addressVisit")}</p>
            {savedAddresses.length ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="savedAddress" className="text-sm font-semibold">{t("savedAddress")}</label>
                <select id="savedAddress" defaultValue="" className={INPUT} aria-describedby="savedAddress-hint"
                  onChange={(e) => {
                    const a = savedAddresses.find((x) => x.id === e.target.value);
                    const form = ref.current;
                    if (!a || !form) return;
                    for (const [k, val] of [["street", a.street], ["postcode", a.postcode], ["city", a.city]] as const) {
                      const input = form.elements.namedItem(k);
                      if (input instanceof HTMLInputElement) input.value = val;
                    }
                  }}>
                  <option value="">{t("savedAddressChoose")}</option>
                  {savedAddresses.map((a) => <option key={a.id} value={a.id}>{addressLine(a)}</option>)}
                </select>
                <p id="savedAddress-hint" className="text-sm text-muted">{t("savedAddressHint")}</p>
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="street" className="text-sm font-semibold">{t("street")}</label>
              <input id="street" name="street" autoComplete="street-address" maxLength={200} defaultValue={v?.street ?? initial.street ?? ""}
                className={INPUT} {...a11y("street")} />
              {err("street")}
            </div>
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="postcode" className="text-sm font-semibold">{t("postcode")}</label>
                <input id="postcode" name="postcode" inputMode="numeric" autoComplete="postal-code" maxLength={4}
                  defaultValue={v?.postcode ?? initial.postcode ?? ""} className={INPUT} {...a11y("postcode")} />
                {err("postcode")}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="city" className="text-sm font-semibold">{t("city")}</label>
                <input id="city" name="city" autoComplete="address-level2" maxLength={100} defaultValue={v?.city ?? initial.city ?? ""}
                  className={INPUT} {...a11y("city")} />
                {err("city")}
              </div>
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="preferredTime" className="text-sm font-semibold">{t("preferredTime")}</label>
          <input id="preferredTime" name="preferredTime" type="datetime-local" min={minTime} step={900}
            defaultValue={v?.preferredTime ?? ""} onChange={(e) => setWhen(e.target.value)}
            className={INPUT} {...a11y("preferredTime", "preferredTime-hint preferredTime-hours")} />
          <p id="preferredTime-hint" className="text-sm text-muted">{t("preferredTimeHint")}</p>
          <p id="preferredTime-hours" aria-live="polite" className="text-sm font-semibold">
            {open === "closed"
              ? t("shopClosedThen")
              : open === "outside" && day?.opensAt && day.closesAt
                ? t("outsideHours", { from: day.opensAt.slice(0, 5), to: day.closesAt.slice(0, 5) })
                : ""}
          </p>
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

      <fieldset className={CARD}>
        <legend className="px-1 text-lg font-semibold">{t("checkoutHeading")}</legend>
        <dl className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between gap-3">
            <dt>{categories.find((c) => c.slug === category)?.name ?? ""}{model ? ` · ${model.name}` : ""}{chosen?.variant ? ` · ${chosen.variant}` : ""}</dt>
            <dd className="font-semibold">{chosen ? chosen.price : t("priceAfterCheck")}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-bold">
            <dt>{t("total")}</dt>
            <dd>{chosen ? chosen.price : t("priceAfterCheck")}</dd>
          </div>
        </dl>
        <details className="text-sm" open={!!state.discountCode}>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary">{t("discountQuestion")}</summary>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discountCode" className="font-semibold">{t("discountCode")}</label>
            <input id="discountCode" name="discountCode" maxLength={30} autoComplete="off" defaultValue={state.discountCode ?? ""}
              aria-invalid={state.error === "badCode" ? true : undefined} className={`${INPUT} uppercase`} />
            <p className="text-muted">{t("discountHint")}</p>
          </div>
        </details>
        {fixed && payOnline ? (
          <div className="flex flex-col gap-2" role="radiogroup" aria-labelledby="payment-heading">
            <p id="payment-heading" className="text-sm font-semibold">{t("paymentHeading")}</p>
            {(["mobilepay", "card", "later"] as const).map((m) => (
              <label key={m} className="inline-flex min-h-11 items-center gap-3">
                <input type="radio" name="payment" value={m} checked={payment === m} onChange={() => setPayment(m)}
                  className="h-5 w-5 accent-[var(--primary)]" />
                <span>
                  <span className="font-semibold">{atKiosk && m === "later" ? t("kioskLater") : t(`paymentOptions.${m}`)}</span>
                  <span className="block text-sm text-muted">{atKiosk && m === "later" ? t("kioskPayHint") : t(`paymentHints.${m}`)}</span>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">{t(fixed ? "payAtShopOnly" : "quoteFlowNote")}{atKiosk ? ` ${t("kioskPayHint")}` : ""}</p>
        )}
        {agreement}
        <div className="flex flex-col gap-2">
          <SubmitButton pendingLabel={t("sending")}>
            {!fixed ? t("submit") : payNow ? t(payment === "card" ? "payCardSubmit" : "payNowSubmit", { price: chosen!.price }) : t("bookSubmit")}
          </SubmitButton>
          <p className="text-sm text-muted">{t(!fixed ? "afterRequest" : payNow ? (payment === "card" ? "afterPayCard" : "afterPayNow") : "afterBook")}</p>
        </div>
      </fieldset>
    </form>
  );
}

function isoWeekday(local: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(local);
  if (!m) return 0;
  const js = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return js === 0 ? 7 : js;
}
