import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { type ApiKeys, openKeys } from "./key-box";
import {
  MOBILEPAY_BASE_URL, type MobilePayEnv, type RemotePayment, credentialPrefix,
} from "./mobilepay-core";

/**
 * Vipps MobilePay ePayment API client. Keys come only from the server
 * environment:
 *   MOBILEPAY_ENV=test|production
 *   MOBILEPAY_<SET>_CLIENT_ID, MOBILEPAY_<SET>_CLIENT_SECRET,
 *   MOBILEPAY_<SET>_SUBSCRIPTION_KEY   (SET is the shop's credential set, e.g. MAIN)
 * The shop's merchant serial number (MSN) is stored per shop in the database.
 * MOBILEPAY_API_URL may point at another base URL (used only by tests).
 */

export type Creds = { env: MobilePayEnv; base: string; clientId: string; clientSecret: string; subscriptionKey: string; msn: string };

export function mobilePayEnv(): MobilePayEnv {
  return process.env.MOBILEPAY_ENV === "production" ? "production" : "test";
}

/** The server-only secret that seals keys stored in the database. */
export function keySecret(): string {
  return process.env.PAYMENT_KEYS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}

/** API keys of a credential set: the server environment first, then keys an admin saved on the site. */
async function apiKeys(set: string): Promise<ApiKeys | null> {
  const prefix = credentialPrefix(set);
  if (!prefix) return null;
  const clientId = process.env[`${prefix}CLIENT_ID`];
  const clientSecret = process.env[`${prefix}CLIENT_SECRET`];
  const subscriptionKey = process.env[`${prefix}SUBSCRIPTION_KEY`];
  if (clientId && clientSecret && subscriptionKey) return { clientId, clientSecret, subscriptionKey };
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("payment_credentials_ciphertext", { p_credential_set: set });
  if (error || typeof data !== "string") return null;
  return openKeys(data, keySecret());
}

export async function credentials(set: string, msn: string): Promise<Creds | null> {
  if (!msn) return null;
  const keys = await apiKeys(set);
  if (!keys) return null;
  const env = mobilePayEnv();
  return { env, base: process.env.MOBILEPAY_API_URL || MOBILEPAY_BASE_URL[env], ...keys, msn };
}

/** Where a credential set's keys come from, if anywhere (values are never shown). */
export async function credentialSource(set: string): Promise<"env" | "site" | null> {
  const prefix = credentialPrefix(set);
  if (!prefix) return null;
  if (["CLIENT_ID", "CLIENT_SECRET", "SUBSCRIPTION_KEY"].every((k) => !!process.env[prefix + k])) return "env";
  return (await apiKeys(set)) ? "site" : null;
}

const SYSTEM_HEADERS = {
  "Vipps-System-Name": "repairnearme",
  "Vipps-System-Version": "1.0.0",
  "Vipps-System-Plugin-Name": "repairnearme-web",
  "Vipps-System-Plugin-Version": "1.0.0",
};

const tokens = new Map<string, { token: string; until: number }>();

async function accessToken(c: Creds): Promise<string> {
  const key = `${c.base}|${c.clientId}|${c.msn}`;
  const cached = tokens.get(key);
  if (cached && cached.until > Date.now()) return cached.token;
  const res = await fetch(`${c.base}/accesstoken/get`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      client_id: c.clientId,
      client_secret: c.clientSecret,
      "Ocp-Apim-Subscription-Key": c.subscriptionKey,
      "Merchant-Serial-Number": c.msn,
      ...SYSTEM_HEADERS,
    },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) throw new MobilePayError(`access token: ${res.status}`, res.status);
  const body = (await res.json()) as { access_token?: string; expires_in?: string | number };
  if (!body.access_token) throw new MobilePayError("access token: empty", 502);
  const seconds = Number(body.expires_in) || 3600;
  tokens.set(key, { token: body.access_token, until: Date.now() + Math.max(60, seconds - 120) * 1000 });
  return body.access_token;
}

export class MobilePayError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function call<T>(c: Creds, method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const token = await accessToken(c);
  const res = await fetch(`${c.base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "Ocp-Apim-Subscription-Key": c.subscriptionKey,
      "Merchant-Serial-Number": c.msn,
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      ...SYSTEM_HEADERS,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Problem details carry a title; never log headers or keys.
    let title = "";
    try {
      title = String((JSON.parse(text) as { title?: string }).title ?? "");
    } catch {}
    throw new MobilePayError(`${method} ${path.split("/").slice(0, 4).join("/")}: ${res.status} ${title}`.trim(), res.status);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

/** WALLET = the MobilePay app; CARD = card details on MobilePay's own card page. */
export function createPayment(c: Creds, p: { reference: string; amountOre: number; returnUrl: string; description: string; phone?: string; method?: "wallet" | "card" }) {
  const card = p.method === "card";
  return call<{ redirectUrl?: string; reference?: string }>(c, "POST", "/epayment/v1/payments", {
    amount: { currency: "DKK", value: p.amountOre },
    paymentMethod: { type: card ? "CARD" : "WALLET" },
    ...(p.phone && !card ? { customer: { phoneNumber: p.phone } } : {}),
    reference: p.reference,
    returnUrl: p.returnUrl,
    userFlow: "WEB_REDIRECT",
    paymentDescription: p.description.slice(0, 100),
  }, p.reference);
}

export function getPayment(c: Creds, reference: string) {
  return call<RemotePayment>(c, "GET", `/epayment/v1/payments/${encodeURIComponent(reference)}`);
}

export function capturePayment(c: Creds, reference: string, amountOre: number) {
  return call(c, "POST", `/epayment/v1/payments/${encodeURIComponent(reference)}/capture`,
    { modificationAmount: { currency: "DKK", value: amountOre } }, `${reference}-capture-${amountOre}`);
}

export function cancelPayment(c: Creds, reference: string) {
  return call(c, "POST", `/epayment/v1/payments/${encodeURIComponent(reference)}/cancel`, {}, `${reference}-cancel`);
}

/** Refund; `key` makes it a separate refund (e.g. one per return) so equal amounts are not merged as a retry. */
export function refundPayment(c: Creds, reference: string, amountOre: number, key?: string) {
  return call(c, "POST", `/epayment/v1/payments/${encodeURIComponent(reference)}/refund`,
    { modificationAmount: { currency: "DKK", value: amountOre } }, key ?? `${reference}-refund-${amountOre}`);
}

export const WEBHOOK_EVENTS = [
  "epayments.payment.authorized.v1", "epayments.payment.aborted.v1", "epayments.payment.expired.v1",
  "epayments.payment.captured.v1", "epayments.payment.cancelled.v1", "epayments.payment.refunded.v1",
  "epayments.payment.terminated.v1",
];

/** Registers our webhook for this MSN. MobilePay only tells us a reference changed; we always read the payment back. */
export function registerWebhook(c: Creds, url: string) {
  return call<{ id?: string }>(c, "POST", "/webhooks/v1/webhooks", { url, events: WEBHOOK_EVENTS });
}

export function listWebhooks(c: Creds) {
  return call<{ webhooks?: { id: string; url: string; events: string[] }[] }>(c, "GET", "/webhooks/v1/webhooks");
}
