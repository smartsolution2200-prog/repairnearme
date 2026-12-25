"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { CATALOGUE_TAG } from "@/lib/catalogue";
import { CATALOGUE_KINDS, CATALOGUE_TABLE, type CatalogueKind, catalogueProblem, readCatalogueItem, readCategoryExtras } from "./catalogue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function back(locale: ReturnType<typeof toLocale>, kind: CatalogueKind, query: Record<string, string>) {
  revalidatePath(`/${locale}/admin/catalogue`);
  return redirect({ href: { pathname: "/admin/catalogue", query: { show: kind, ...query } }, locale });
}

/** Adds or edits a repair category or brand. The page checks for admin; RLS (admin write policies) checks again. */
export async function saveCatalogueItem(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const kind = CATALOGUE_KINDS.find((k) => k === formData.get("kind")) ?? "categories";
  const id = String(formData.get("id") ?? "");
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  if (id && !UUID.test(id)) return back(locale, kind, { error: "generic" });
  const item = readCatalogueItem((k) => formData.get(k));
  const problem = catalogueProblem(item, !id);
  if (problem) return back(locale, kind, { error: problem });

  const supabase = await createClient();
  const extras = kind === "categories" ? readCategoryExtras((k) => formData.get(k)) : {};
  if (!extras) return back(locale, kind, { error: "generic" });
  // A new repair joins the device price lists only when that box is ticked.
  const device = kind === "categories" && !id ? { device_repair: formData.get("deviceRepair") === "on" } : {};
  const row = { name_da: item.nameDa, name_en: item.nameEn, sort_order: item.sortOrder, ...extras, ...device };
  const { error, count } = id
    ? await supabase.from(CATALOGUE_TABLE[kind]).update(row, { count: "exact" }).eq("id", id)
    : await supabase.from(CATALOGUE_TABLE[kind]).insert({ ...row, slug: item.slug, active: true }, { count: "exact" });
  if (error || count !== 1) {
    console.error("catalogue save failed", kind, error?.code, count);
    return back(locale, kind, { error: error?.code === "23505" ? "slugTaken" : "generic" });
  }
  updateTag(CATALOGUE_TAG);
  return back(locale, kind, { done: id ? "saved" : "added" });
}

/** Switches a category or brand off (hidden from search and booking; history kept) or on again. */
export async function setCatalogueItemActive(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const kind = CATALOGUE_KINDS.find((k) => k === formData.get("kind")) ?? "categories";
  const id = String(formData.get("id") ?? "");
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  if (!UUID.test(id)) return back(locale, kind, { error: "generic" });
  const active = formData.get("active") === "1";
  const supabase = await createClient();
  const { error, count } = await supabase.from(CATALOGUE_TABLE[kind]).update({ active }, { count: "exact" }).eq("id", id);
  if (error || count !== 1) {
    console.error("catalogue active failed", kind, error?.code, count);
    return back(locale, kind, { error: "generic" });
  }
  updateTag(CATALOGUE_TAG);
  return back(locale, kind, { done: active ? "shown" : "hidden" });
}
