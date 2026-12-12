"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { CATALOGUE_TAG } from "@/lib/catalogue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FILTERS = ["type", "brand", "cat", "q", "page"] as const;

type Fd = FormData;
const str = (fd: Fd, k: string) => String(fd.get(k) ?? "").trim();
const slugOrNull = (v: string) => (SLUG.test(v) ? v : null);
const uuidOrNull = (v: string) => (UUID.test(v) ? v : null);
const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));

/** Back to the page with the same filters and a result message. */
function back(fd: Fd, query: Record<string, string>) {
  const locale = toLocale(fd.get("locale"));
  const keep: Record<string, string> = {};
  for (const k of FILTERS) { const v = str(fd, k); if (v) keep[k] = v; }
  revalidatePath(`/${locale}/admin/prices`);
  updateTag(CATALOGUE_TAG);
  return redirect({ href: { pathname: "/admin/prices", query: { ...keep, ...query } }, locale });
}

/** Changes many standard prices at once (filters from the page). The database checks the admin role again. */
export async function bulkUpdateDefaultPrices(fd: Fd): Promise<void> {
  await requireArea("admin", toLocale(fd.get("locale")));
  const mode = str(fd, "mode");
  const value = num(str(fd, "value"));
  if (!["percent", "add", "set"].includes(mode) || !Number.isFinite(value)) return back(fd, { error: "value" });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bulk_update_default_prices", {
    p_device_type: slugOrNull(str(fd, "type")),
    p_brand: slugOrNull(str(fd, "brand")),
    p_category: uuidOrNull(str(fd, "cat")),
    p_mode: mode,
    p_value: value,
    p_end_9: fd.get("end9") === "1",
  });
  if (error) { console.error("bulk default prices failed", error.code); return back(fd, { error: error.code === "22023" ? "value" : "generic" }); }
  return back(fd, { done: "bulk", n: String(data ?? 0) });
}

/** Saves one standard price. */
export async function saveDefaultPrice(fd: Fd): Promise<void> {
  await requireArea("admin", toLocale(fd.get("locale")));
  const model = uuidOrNull(str(fd, "model"));
  const cat = uuidOrNull(str(fd, "category"));
  const kr = num(str(fd, "price"));
  if (!model || !cat || !Number.isFinite(kr) || kr < 0 || kr > 100000) return back(fd, { error: "value" });
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("default_model_prices")
    .update({ price_ore: Math.round(kr * 100), active: fd.get("active") !== "0" }, { count: "exact" })
    .eq("model_id", model).eq("category_id", cat).eq("variant", String(fd.get("variant") ?? ""));
  if (error || count !== 1) { console.error("save default price failed", error?.code, count); return back(fd, { error: "generic" }); }
  return back(fd, { done: "saved" });
}

/** Pushes the standard list to one shop or all shops ("missing" keeps shop prices, "replace" overwrites). */
export async function applyDefaultPrices(fd: Fd): Promise<void> {
  await requireArea("admin", toLocale(fd.get("locale")));
  const mode = str(fd, "applyMode") === "replace" ? "replace" : "missing";
  const shop = str(fd, "shop");
  if (shop !== "all" && !UUID.test(shop)) return back(fd, { error: "generic" });
  if (mode === "replace" && fd.get("confirm") !== "1") return back(fd, { error: "confirm" });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_default_prices", { p_partner_id: shop === "all" ? null : shop, p_mode: mode });
  if (error) { console.error("apply default prices failed", error.code); return back(fd, { error: "generic" }); }
  return back(fd, { done: "applied", n: String(data ?? 0) });
}

/** Makes one shop's active prices the standard list. */
export async function copyShopPricesToDefault(fd: Fd): Promise<void> {
  await requireArea("admin", toLocale(fd.get("locale")));
  const shop = str(fd, "shop");
  if (!UUID.test(shop)) return back(fd, { error: "generic" });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_partner_prices_to_default", { p_partner_id: shop });
  if (error) { console.error("copy shop prices failed", error.code); return back(fd, { error: "generic" }); }
  return back(fd, { done: "copied", n: String(data ?? 0) });
}
