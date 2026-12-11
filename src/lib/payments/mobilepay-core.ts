/**
 * MobilePay (Vipps MobilePay ePayment API) helpers without server
 * dependencies, so they can be unit-tested.
 */

export type PaymentState =
  | "created" | "authorized" | "captured" | "refunded" | "cancelled"
  | "aborted" | "expired" | "terminated" | "failed";

export type MobilePayEnv = "test" | "production";

export const MOBILEPAY_BASE_URL: Record<MobilePayEnv, string> = {
  test: "https://apitest.vipps.no",
  production: "https://api.vipps.no",
};

/** Payment states in which money is reserved or taken (a live payment). */
export const LIVE_STATES: readonly PaymentState[] = ["created", "authorized", "captured"];

export type Aggregate = { authorized: number; captured: number; refunded: number; cancelled: number };

/** The ePayment GET /payments/{reference} answer, the parts we use. */
export type RemotePayment = {
  state?: string;
  aggregate?: {
    authorizedAmount?: { value?: number };
    capturedAmount?: { value?: number };
    refundedAmount?: { value?: number };
    cancelledAmount?: { value?: number };
  };
};

/** Turns MobilePay's state and amounts into our state. */
export function toPaymentState(p: RemotePayment): { state: PaymentState; amounts: Aggregate } {
  const a = p.aggregate ?? {};
  const amounts: Aggregate = {
    authorized: a.authorizedAmount?.value ?? 0,
    captured: a.capturedAmount?.value ?? 0,
    refunded: a.refundedAmount?.value ?? 0,
    cancelled: a.cancelledAmount?.value ?? 0,
  };
  let state: PaymentState;
  switch (p.state) {
    case "CREATED": state = "created"; break;
    case "ABORTED": state = "aborted"; break;
    case "EXPIRED": state = "expired"; break;
    case "AUTHORIZED":
    case "TERMINATED":
      if (amounts.refunded > 0 && amounts.refunded >= amounts.captured) state = "refunded";
      else if (amounts.captured > 0) state = "captured";
      else if (amounts.cancelled > 0 || p.state === "TERMINATED") state = amounts.cancelled > 0 ? "cancelled" : "terminated";
      else state = "authorized";
      break;
    default: state = "failed";
  }
  return { state, amounts };
}

/** A MobilePay reference: 8-64 of a-z, A-Z, 0-9 and "-". Unique per attempt. */
export function paymentReference(jobReference: string, now: number = Date.now()): string {
  const base = jobReference.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40) || "job";
  return `rnm-${base}-${now.toString(36)}`;
}

/** Credential set name -> env var prefix: "main" -> "MOBILEPAY_MAIN_". */
export function credentialPrefix(set: string): string | null {
  return /^[a-z0-9_]{1,32}$/.test(set) ? `MOBILEPAY_${set.toUpperCase()}_` : null;
}

/** MobilePay wants the phone as digits with country code, no "+": "4512345678". */
export function toMobilePayPhone(e164: string | null): string | undefined {
  return e164 ? e164.replace(/^\+/, "") : undefined;
}

/** What the shop may do with a payment in this state. */
export function paymentActions(state: PaymentState, jobDone: boolean): { capture: boolean; cancel: boolean; refund: boolean } {
  return {
    capture: state === "authorized" && jobDone,
    cancel: state === "authorized" || state === "created",
    refund: state === "captured",
  };
}

/** Repair statuses from which the shop may take the reserved money. */
export const CAPTURE_STATUSES = ["repair_completed", "ready_for_collection", "out_for_delivery", "completed"] as const;
