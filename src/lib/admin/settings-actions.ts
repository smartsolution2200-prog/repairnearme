"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SETTING_KEYS, SETTINGS_TAG } from "@/lib/site-settings";

/** Saves the settings or website-content form; the database checks the admin role. */
export async function saveSettings(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  await requireArea("admin", locale);
  const back = formData.get("back") === "content" ? "/admin/content" : "/admin/settings";
  const supabase = await createClient();
  let failed = false;
  for (const key of SETTING_KEYS) {
    if (!formData.has(key)) continue;
    const raw = formData.getAll(key).map(String);
    const value = key === "bookings_paused" ? (raw.includes("true") ? "true" : "") : (raw[0] ?? "").trim().slice(0, 500);
    const { error } = await supabase.rpc("admin_save_setting", { p_key: key, p_value: value });
    if (error) { console.error("save setting failed", key, error.code); failed = true; }
  }
  updateTag(SETTINGS_TAG);
  revalidatePath(`/${locale}`, "layout");
  return redirect({ href: { pathname: back, query: { saved: failed ? "0" : "1" } }, locale });
}

/** Creates or updates a discount code. */
export async function saveDiscount(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  await requireArea("admin", locale);
  const id = String(formData.get("id") ?? "");
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const pct = Number(String(formData.get("percent") ?? "").replace(",", "."));
  const maxUses = Number(formData.get("maxUses") ?? "");
  const until = String(formData.get("validUntil") ?? "");
  const ok = /^[A-Z0-9-]{3,30}$/.test(code) && pct > 0 && pct <= 100;
  if (!ok) return redirect({ href: { pathname: "/admin/discounts", query: { saved: "0" } }, locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_discount", {
    p_id: /^[0-9a-f-]{36}$/.test(id) ? id : null,
    p_code: code,
    p_percent_bp: Math.round(pct * 100),
    p_valid_until: /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null,
    p_max_uses: Number.isInteger(maxUses) && maxUses > 0 ? maxUses : null,
    p_active: formData.get("active") !== "false",
    p_note: String(formData.get("note") ?? "").slice(0, 200),
  });
  if (error) console.error("save discount failed", error.code);
  return redirect({ href: { pathname: "/admin/discounts", query: { saved: error ? "0" : "1" } }, locale });
}
