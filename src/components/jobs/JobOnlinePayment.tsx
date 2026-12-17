import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { checkJobPayment, manageJobPayment, startJobPayment } from "@/lib/payments/actions";
import { CAPTURE_STATUSES, paymentActions, type PaymentState } from "@/lib/payments/mobilepay-core";
import type { OnlinePayment } from "@/lib/payments/load";
import { formatKr } from "@/lib/partners/services";

const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-background";
const DANGER = "inline-flex min-h-11 items-center justify-center rounded-full border border-danger px-4 font-semibold text-danger hover:bg-danger-soft";

const NOTICES = [
  "error", "live", "not_configured", "status", "quote_open", "no_price", "already_paid", "not_enabled",
  "not_capture", "not_cancel", "not_refund", "capture_failed", "cancel_failed", "refund_failed",
  "pay_later", "price_changed",
] as const;
const STATES = ["created", "authorized", "captured", "refunded", "cancelled", "aborted", "expired", "terminated", "failed"] as const;

/** MobilePay on the booking page: the customer pays; the shop captures, cancels or refunds. */
export default async function JobOnlinePayment({
  data, jobId, jobStatus, locale, isCustomer, canManage, notice,
}: {
  data: OnlinePayment; jobId: string; jobStatus: string; locale: Locale; isCustomer: boolean; canManage: boolean; notice?: string;
}) {
  if (!data.enabled) return null;
  const t = await getTranslations({ locale, namespace: "OnlinePayment" });
  const latest = data.payments[0];
  const state = (STATES as readonly string[]).includes(latest?.state ?? "") ? (latest!.state as PaymentState) : null;
  const done = (CAPTURE_STATUSES as readonly string[]).includes(jobStatus);
  const can = state && canManage ? paymentActions(state, done) : null;
  const noticeState = notice?.startsWith("state_") ? notice.slice(6) : null;
  const known = (NOTICES as readonly string[]).includes(notice ?? "") ? notice : null;
  const hidden = (op?: string) => (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="jobId" value={jobId} />
      {latest ? <input type="hidden" name="paymentId" value={latest.id} /> : null}
      {op ? <input type="hidden" name="op" value={op} /> : null}
    </>
  );

  return (
    <section aria-labelledby="online-payment-heading" className={CARD}>
      <h2 id="online-payment-heading" className="text-lg font-semibold">{t("heading")}</h2>
      {noticeState && (STATES as readonly string[]).includes(noticeState) ? (
        <p role="status" className="rounded-lg border border-border p-3 text-sm font-semibold">{t(`stateNotice.${noticeState as PaymentState}`)}</p>
      ) : null}
      {known === "pay_later" || known === "price_changed" ? (
        <p role="status" className="rounded-lg border border-border p-3 text-sm font-semibold">{t(`notice.${known}`)}</p>
      ) : known ? <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-3 text-sm text-danger">{t(`notice.${known}`)}</p> : null}

      {latest && state ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{t(`state.${state}`, { amount: formatKr(latest.amount_ore, locale) })}</p>
          <p className="text-sm">{t(latest.method === "card" ? "methodCard" : "methodWallet")}</p>
          {latest.refunded_ore > 0 ? <p className="text-sm">{t("refunded", { amount: formatKr(latest.refunded_ore, locale) })}</p> : null}
          <p className="text-sm text-muted">{t("reference", { ref: latest.reference })}</p>
          {latest.environment === "test" ? <p className="badge-warning self-start">{t("testMode")}</p> : null}
        </div>
      ) : null}

      {isCustomer && data.quote ? (
        data.quote.payable && data.quote.amountOre ? (
          <form action={startJobPayment} className="flex flex-col gap-2">
            {hidden()}
            <p className="text-sm text-muted">{t("payHelp")}</p>
            <div className="flex flex-wrap gap-3">
              <button type="submit" name="method" value="wallet" className={BTN}>{t("pay", { amount: formatKr(data.quote.amountOre, locale) })}</button>
              <button type="submit" name="method" value="card" className={OUTLINE}>{t("payCard", { amount: formatKr(data.quote.amountOre, locale) })}</button>
            </div>
          </form>
        ) : data.quote.reason && ["status", "quote_open", "no_price"].includes(data.quote.reason) ? (
          <p className="text-sm text-muted">{t(`why.${data.quote.reason as "status" | "quote_open" | "no_price"}`)}</p>
        ) : null
      ) : null}

      {canManage && !latest ? <p className="text-sm text-muted">{t("shopWaiting")}</p> : null}
      {canManage && state === "authorized" && !done ? (
        <p className="text-sm text-muted">{t(jobStatus === "requested" ? "prepaidConfirm" : "captureLater")}</p>
      ) : null}
      {latest ? (
        <div className="flex flex-wrap gap-3">
          {can?.capture ? (
            <form action={manageJobPayment}>{hidden("capture")}<button type="submit" className={BTN}>{t("capture", { amount: formatKr(latest.amount_ore, locale) })}</button></form>
          ) : null}
          {can?.cancel ? (
            <form action={manageJobPayment}>{hidden("cancel")}<button type="submit" className={DANGER}>{t("cancel")}</button></form>
          ) : null}
          {can?.refund ? (
            <form action={manageJobPayment}>{hidden("refund")}<button type="submit" className={DANGER}>{t("refund", { amount: formatKr(latest.captured_ore - latest.refunded_ore, locale) })}</button></form>
          ) : null}
          <form action={checkJobPayment}>{hidden()}<button type="submit" className={OUTLINE}>{t("check")}</button></form>
        </div>
      ) : null}
      <p className="text-sm text-muted">{t("how")}</p>
    </section>
  );
}
