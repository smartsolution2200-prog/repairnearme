"use server";

import { revalidatePath } from "next/cache";
import { getUserAccess } from "@/lib/auth/access";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { parseKr } from "./price";

// Admin: hide a part from the webshop, set its price by hand, or give it its own name. The database
// functions check the role again and write the audit log.

export type PartAdminState = { status: "idle" | "saved" | "bad" | "failed" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function adminPart(formData: FormData): Promise<string | null> {
  const id = String(formData.get("id") ?? "");
  const me = await getUserAccess();
  return me?.access.platformRoles.includes("admin") && UUID.test(id) ? id : null;
}

function refresh(formData: FormData) {
  const locale = toLocale(formData.get("locale"));
  revalidatePath(`/${locale}/parts`);
  revalidatePath(`/${locale}/admin/parts`);
}

export async function setPartHidden(_prev: PartAdminState, formData: FormData): Promise<PartAdminState> {
  const id = await adminPart(formData);
  if (!id) return { status: "failed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_part_hidden", { p_id: id, p_hidden: formData.get("hidden") === "true" });
  if (error) {
    console.error("part hide", error.code, error.message);
    return { status: "failed" };
  }
  refresh(formData);
  return { status: "saved" };
}

export async function savePartPrice(_prev: PartAdminState, formData: FormData): Promise<PartAdminState> {
  const id = await adminPart(formData);
  if (!id) return { status: "failed" };
  const auto = formData.get("op") === "auto";
  const price = auto ? null : parseKr(formData.get("price"));
  const trade = auto ? null : parseKr(formData.get("trade"));
  if (price === "bad" || trade === "bad") return { status: "bad" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_part_price", { p_id: id, p_price_ore: price, p_trade_ex_ore: trade });
  if (error) {
    console.error("part price", error.code, error.message);
    return { status: "failed" };
  }
  refresh(formData);
  return { status: "saved" };
}

export async function savePartTitle(_prev: PartAdminState, formData: FormData): Promise<PartAdminState> {
  const id = await adminPart(formData);
  if (!id) return { status: "failed" };
  const reset = formData.get("op") === "reset";
  const title = reset ? "" : String(formData.get("title") ?? "").replace(/\s+/g, " ").trim();
  if (!reset && (title.length < 2 || title.length > 200)) return { status: "bad" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_part_title", { p_id: id, p_title: title || null });
  if (error) {
    console.error("part title", error.code, error.message);
    return { status: error.code === "22023" ? "bad" : "failed" };
  }
  refresh(formData);
  return { status: "saved" };
}
