"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { captureJobIfDue } from "@/lib/payments/flow";
import { createServiceClient } from "@/lib/supabase/service";
import { type KioskAction, type KioskBlock, isKioskAction, isKioskBlock, readCode, readKey } from "./codes";
import { afterKioskStep } from "./notify";
import { KIOSK_COOKIE, hashKey, kioskKeyHash, loadKiosk } from "./session";

export type KioskFound = { reference: string; device: string; customer: string; shop: string };
export type KioskLookup =
  | { state: "ok"; code: string; action: KioskAction; found: KioskFound }
  | { state: "blocked"; block: KioskBlock; found?: KioskFound }
  | { state: "signedOut" }
  | { state: "error" };

/** Opens the app on this device with the kiosk's own link (scanned, pasted or opened). */
export async function openKiosk(raw: string): Promise<"ok" | "badKey" | "error"> {
  const key = readKey(String(raw ?? "").slice(0, 400));
  if (!key) return "badKey";
  const kiosk = await loadKiosk(hashKey(key));
  if (kiosk === "error") return "error";
  if (!kiosk) return "badKey";
  (await cookies()).set(KIOSK_COOKIE, key, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/[locale]/kiosk", "page");
  return "ok";
}

/** What a scanned or typed code means right now. Moves nothing; it only collects a payment that is already due. */
export async function findKioskCode(raw: string): Promise<KioskLookup> {
  const code = readCode(String(raw ?? "").slice(0, 100));
  if (!code) return { state: "blocked", block: "unknown" };
  const hash = await kioskKeyHash();
  const db = createServiceClient();
  if (!hash) return { state: "signedOut" };
  if (!db) return { state: "error" };
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await db.rpc("kiosk_lookup", { p_key_hash: hash, p_code: code });
    if (error) {
      if (error.code === "42501") return { state: "signedOut" };
      console.error("kiosk lookup failed", error.code);
      return { state: "error" };
    }
    const r = data as { job_id?: string; action?: string; blocked: string | null } & Partial<KioskFound>;
    // The money may still only be reserved: collect it when it is due, then look once more.
    if (r.blocked === "unpaid" && r.job_id && attempt === 0) {
      await captureJobIfDue(r.job_id);
      continue;
    }
    const found = r.reference ? { reference: r.reference, device: r.device ?? "", customer: r.customer ?? "", shop: r.shop ?? "" } : undefined;
    if (r.blocked) return { state: "blocked", block: isKioskBlock(r.blocked) ? r.blocked : "unknown", found };
    return found && isKioskAction(r.action) ? { state: "ok", code, action: r.action, found } : { state: "error" };
  }
}

/** Takes the step the kiosk confirmed. The database refuses it when something changed since the scan. */
export async function takeKioskStep(rawCode: string, action: string): Promise<"ok" | "changed" | "signedOut" | "error"> {
  const code = readCode(String(rawCode ?? "").slice(0, 100));
  if (!code || !isKioskAction(action)) return "error";
  const hash = await kioskKeyHash();
  const db = createServiceClient();
  if (!hash) return "signedOut";
  if (!db) return "error";
  const { data, error } = await db.rpc("kiosk_step", { p_key_hash: hash, p_code: code, p_action: action });
  if (error) {
    if (error.code === "42501") return "signedOut";
    if (error.code === "22023") return "changed";
    console.error("kiosk step failed", error.code);
    return "error";
  }
  await afterKioskStep(String(data), action);
  revalidatePath("/[locale]/kiosk", "page");
  return "ok";
}
