import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encrypts MobilePay API keys before they are stored in the database.
 * AES-256-GCM with a key derived (HKDF-SHA256) from a server-only secret
 * that never enters the database. Format: "v1:<iv>:<tag>:<ciphertext>" (base64url).
 */
function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "repairnearme-payment-keys", "v1", 32));
}

export type ApiKeys = { clientId: string; clientSecret: string; subscriptionKey: string };

export function sealKeys(keys: ApiKeys, secret: string): string {
  if (!secret || secret.length < 32) throw new Error("server secret missing");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(keys), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(":");
}

/** Null when the box is damaged or was sealed with another secret. */
export function openKeys(box: string, secret: string): ApiKeys | null {
  try {
    const [v, iv, tag, ct] = box.split(":");
    if (v !== "v1" || !iv || !tag || !ct || !secret) return null;
    const d = createDecipheriv("aes-256-gcm", deriveKey(secret), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    const o = JSON.parse(Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8")) as ApiKeys;
    return o.clientId && o.clientSecret && o.subscriptionKey ? o : null;
  } catch {
    return null;
  }
}

/** Light checks on what an admin pasted (trimmed, no spaces, sane length). */
export function cleanKey(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return /^[\x21-\x7e]{8,200}$/.test(s) ? s : null;
}

/** Same sealing for any small set of secrets (e.g. supplier API keys), with its own derived key. */
export function sealJson(value: Record<string, string>, secret: string, purpose: string): string {
  if (!secret || secret.length < 32) throw new Error("server secret missing");
  const key = Buffer.from(hkdfSync("sha256", secret, `repairnearme-${purpose}`, "v1", 32));
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(":");
}

export function openJson(box: string, secret: string, purpose: string): Record<string, string> | null {
  try {
    const [v, iv, tag, ct] = box.split(":");
    if (v !== "v1" || !iv || !tag || !ct || !secret) return null;
    const key = Buffer.from(hkdfSync("sha256", secret, `repairnearme-${purpose}`, "v1", 32));
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    const o = JSON.parse(Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8"));
    return o && typeof o === "object" ? (o as Record<string, string>) : null;
  } catch {
    return null;
  }
}
