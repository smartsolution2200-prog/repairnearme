"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { getUserAccess } from "@/lib/auth/access";
import { toLocale } from "@/lib/auth/redirects";
import { siteBaseUrl } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { isKioskAction, readKioskForm } from "./codes";
import { afterKioskStep } from "./notify";
import { type QrData, qrData } from "./qr";
import { hashKey } from "./session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function isAdmin() {
  return Boolean((await getUserAccess())?.access.platformRoles.includes("admin"));
}

function back(locale: ReturnType<typeof toLocale>, query: Record<string, string>) {
  revalidatePath(`/${locale}/admin/kiosks`);
  return redirect({ href: { pathname: "/admin/kiosks", query }, locale });
}

/** Adds or changes a kiosk: address, commission, deadline and the shops that collect there. */
export async function saveKiosk(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const id = String(formData.get("id") ?? "");
  const form = readKioskForm((k) => formData.get(k));
  if (!form || (id && !UUID.test(id))) return back(locale, { error: "fields" });
  const shops = formData.getAll("shops").map(String).filter((s) => UUID.test(s));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_kiosk", { p_id: id || null, p: form, p_partner_ids: shops });
  if (error) console.error("kiosk save failed", error.code);
  return back(locale, error ? { error: "generic" } : { done: "saved" });
}

export type KioskLinkState = { link?: string; qr?: QrData; error?: boolean };

/** A new app link for a kiosk. It is shown once; the old link stops working. */
export async function createKioskLink(_prev: KioskLinkState, formData: FormData): Promise<KioskLinkState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id) || !(await isAdmin())) return { error: true };
  const key = randomBytes(32).toString("base64url");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_kiosk_key", { p_id: id, p_key_hash: hashKey(key) });
  if (error) {
    console.error("kiosk link failed", error.code);
    return { error: true };
  }
  // After "#", so the secret is never sent in a request or written to a log.
  const link = `${siteBaseUrl()}/${toLocale(formData.get("locale"))}/kiosk#k=${key}`;
  return { link, qr: qrData(link) };
}

/** Everything else an admin does here: close a link, take a step by hand, drop the kiosk from a booking, record a payout. */
export async function kioskAdminAction(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const id = String(formData.get("id") ?? "");
  const what = String(formData.get("what") ?? "");
  if (!UUID.test(id)) return back(locale, { error: "generic" });
  const supabase = await createClient();
  const call = () => {
    if (what === "close") return supabase.rpc("admin_set_kiosk_key", { p_id: id, p_key_hash: null });
    if (what === "remove") return supabase.rpc("admin_remove_job_kiosk", { p_job_id: id });
    if (what === "paid") return supabase.rpc("admin_kiosk_commission_paid", { p_id: id, p_total_ore: Number(formData.get("total")) || 0 });
    return isKioskAction(what) ? supabase.rpc("admin_kiosk_step", { p_job_id: id, p_action: what }) : null;
  };
  const result = await call();
  if (!result) return back(locale, { error: "generic" });
  if (result.error) {
    console.error("kiosk admin action failed", what, result.error.code);
    return back(locale, { error: result.error.code === "22023" ? "changed" : "generic" });
  }
  if (isKioskAction(what)) await afterKioskStep(id, what);
  return back(locale, { done: what === "paid" ? "paid" : "updated" });
}
