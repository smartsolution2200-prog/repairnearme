"use server";

import { revalidatePath } from "next/cache";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { managedPartner } from "./manage";
import { readBrands, readServices, type ServicesErrors } from "./services";

export type ServicesState = {
  status: "idle" | "saved" | "error";
  error?: "fixFields" | "notAllowed" | "noneOffered" | "generic";
  errors?: ServicesErrors;
  /** What the user typed, to show again after an error. */
  offered?: string[];
  prices?: Record<string, string>;
  brands?: string[];
};

/**
 * Saves which repairs a partner offers, their starting prices and the brands
 * they repair. Services that are switched off are kept but marked inactive,
 * so their price is remembered. RLS allows only owners and managers.
 */
export async function saveServices(_prev: ServicesState, formData: FormData): Promise<ServicesState> {
  const partnerId = await managedPartner(formData);
  if (!partnerId) return { status: "error", error: "notAllowed" };

  const supabase = await createClient();
  const [cats, brands] = await Promise.all([
    supabase.from("service_categories").select("id, slug").eq("active", true),
    supabase.from("brands").select("id, slug").eq("active", true),
  ]);
  if (cats.error || brands.error || !cats.data || !brands.data) {
    console.error("catalogue read failed", cats.error?.code, brands.error?.code);
    return { status: "error", error: "generic" };
  }

  const get = (k: string) => formData.get(k);
  const { rows, errors, raw } = readServices(get, cats.data.map((c) => c.slug as string));
  const chosenBrands = readBrands(get, brands.data.map((b) => b.slug as string));
  const echo = { offered: rows.filter((r) => r.offered).map((r) => r.slug), prices: raw, brands: chosenBrands };
  if (Object.keys(errors).length) return { status: "error", error: "fixFields", errors, ...echo };
  if (!echo.offered.length) return { status: "error", error: "noneOffered", ...echo };

  const catId = new Map(cats.data.map((c) => [c.slug as string, c.id as string]));
  const brandId = new Map(brands.data.map((b) => [b.slug as string, b.id as string]));

  // Two writes so every row in each has the same columns: switched-off
  // services keep their remembered price.
  const on = rows.filter((r) => r.offered);
  const off = rows.filter((r) => !r.offered);
  const svcOn = await supabase.from("partner_services").upsert(
    on.map((r) => ({ partner_id: partnerId, category_id: catId.get(r.slug)!, active: true, price_from_ore: r.priceOre })),
    { onConflict: "partner_id,category_id" },
  );
  const svc = svcOn.error || !off.length
    ? svcOn
    : await supabase.from("partner_services").upsert(
        off.map((r) => ({ partner_id: partnerId, category_id: catId.get(r.slug)!, active: false })),
        { onConflict: "partner_id,category_id" },
      );
  if (svc.error) {
    console.error("partner services save failed", svc.error.code);
    return { status: "error", error: "generic", ...echo };
  }

  const keepIds = chosenBrands.map((s) => brandId.get(s)!);
  const removeQuery = supabase.from("partner_brands").delete().eq("partner_id", partnerId);
  const removed = keepIds.length
    ? await removeQuery.not("brand_id", "in", `(${keepIds.join(",")})`)
    : await removeQuery;
  const added = keepIds.length
    ? await supabase
        .from("partner_brands")
        .upsert(
          keepIds.map((id) => ({ partner_id: partnerId, brand_id: id })),
          { onConflict: "partner_id,brand_id", ignoreDuplicates: true },
        )
    : { error: null };
  if (removed.error || added.error) {
    console.error("partner brands save failed", removed.error?.code, added.error?.code);
    return { status: "error", error: "generic", ...echo };
  }

  const locale = toLocale(formData.get("locale"));
  revalidatePath(`/${locale}/partner/services`);
  return { status: "saved", ...echo };
}
