import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { isLate, qrText, shopStep, showCode } from "@/lib/kiosk/codes";
import type { JobKiosk } from "@/lib/kiosk/load";
import { qrData } from "@/lib/kiosk/qr";
import { dateTimeFormat } from "@/lib/jobs/load";
import type { JobStatus } from "@/lib/jobs/status";
import QrImage from "./QrImage";

function Place({ k }: { k: JobKiosk }) {
  const address = `${k.street}, ${k.postcode} ${k.city}`;
  return (
    <div>
      <p className="font-semibold">{k.name}</p>
      <p><a className="text-primary underline" target="_blank" rel="noreferrer"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}>{address}</a></p>
      {k.hours_note ? <p className="text-sm text-muted">{k.hours_note}</p> : null}
      {k.phone ? <p className="text-sm"><a className="text-primary underline" href={`tel:${k.phone.replace(/[^+\d]/g, "")}`}>{k.phone}</a></p> : null}
    </div>
  );
}

function Code({ code, label }: { code: string; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 self-start rounded-xl border border-border bg-white p-3 text-black">
      <QrImage data={qrData(qrText(code))} label={label} />
      <p className="font-mono text-xl font-bold tracking-wider">{showCode(code)}</p>
    </div>
  );
}

/** On the customer's booking page: where to go, what to show, and what happens now. */
export async function CustomerKioskCard({ k, status, paid, owner, locale }: { k: JobKiosk; status: JobStatus; paid: boolean; owner: boolean; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "KioskJob" });
  const ended = status === "cancelled" || status === "rejected";
  const finished = k.stage === "handed_out" || k.stage === "handed_back";
  if (ended && k.stage === "awaiting_dropoff") return null;
  const now = ended && !finished ? (k.stage === "with_technician" ? "ended_away" : "ended_here") : k.stage;
  return (
    <section aria-labelledby="kiosk-heading" className="flex flex-col gap-4 rounded-card border-2 border-primary bg-background p-5">
      <h2 id="kiosk-heading" className="text-lg font-semibold">{t("heading")}</h2>
      <p>{t(`customer.${now}`, { kiosk: k.name })}</p>
      {k.stage === "ready" && !ended && !paid ? <p className="font-semibold text-danger">{t("payFirst")}</p> : null}
      {k.due_at && !ended && (k.stage === "at_kiosk" || k.stage === "with_technician") ? (
        <p className="font-semibold">{t("due", { date: dateTimeFormat(locale).format(new Date(k.due_at)) })}</p>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {owner && k.code && !finished ? <Code code={k.code} label={t("customerCode", { code: showCode(k.code) })} /> : null}
        <Place k={k} />
      </div>
      {owner && k.code && !finished ? <p className="text-sm text-muted">{t("customerCodeHelp")}</p> : null}
    </section>
  );
}

/** On the shop's job card: collect here, bring it back here, by when, and the technician's code. */
export async function ShopKioskCard({ k, status, declined, now, locale }: { k: JobKiosk; status: JobStatus; /** The customer said no to the price, so it goes back unrepaired. */ declined: boolean; now: number; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "KioskJob" });
  const late = isLate(k.due_at, k.stage, now);
  const step = shopStep(k.stage, status, declined);
  const show = k.code && (k.stage === "at_kiosk" || k.stage === "with_technician");
  return (
    <section aria-label={t("heading")} className={`flex flex-col gap-3 rounded-card border-2 p-4 ${late ? "border-danger" : "border-primary"}`}>
      <p className="font-semibold">{t(`shop.${step}`, { kiosk: k.name })}</p>
      {k.due_at && (k.stage === "at_kiosk" || k.stage === "with_technician") ? (
        <p className={late ? "font-bold text-danger" : ""}>{t(late ? "late" : "due", { date: dateTimeFormat(locale).format(new Date(k.due_at)) })}</p>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {show ? <Code code={k.code!} label={t("shopCode", { code: showCode(k.code!) })} /> : null}
        <Place k={k} />
      </div>
      {show ? <p className="text-sm text-muted">{t("shopCodeHelp")}</p> : null}
    </section>
  );
}
