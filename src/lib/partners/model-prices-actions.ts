"use server";

import { revalidatePath } from "next/cache";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { getModels } from "@/lib/catalogue";
import { findModel, normalise } from "@/lib/search/device";
import { managedPartner } from "./manage";
import { parseModelPriceLines, type LineError } from "./model-prices";
import { CATEGORY_KEYWORDS, parsePriceKr } from "./services";

export type ModelPricesState = {
  status: "idle" | "saved" | "error";
  error?: "notAllowed" | "fixLines" | "tooMany" | "generic";
  /** The first problem lines, to show next to the text. */
  lines?: LineError[];
  more?: number;
  saved?: number;
  text?: string;
};

/**
 * Replaces the partner's price list per model with the pasted lines. Nothing
 * is saved while any line has a problem. Prices left out are switched off.
 * RLS (through replace_partner_model_prices) allows only owners and managers.
 */
export async function saveModelPrices(_prev: ModelPricesState, formData: FormData): Promise<ModelPricesState> {
  const text = String(formData.get("prices") ?? "").slice(0, 1_000_000);
  const partnerId = await managedPartner(formData);
  if (!partnerId) return { status: "error", error: "notAllowed", text };

  const supabase = await createClient();
  const [models, cats] = await Promise.all([
    getModels(),
    supabase.from("service_categories").select("id, slug, name_da, name_en").eq("active", true).eq("device_repair", true),
  ]);
  if (!models || cats.error || !cats.data) return { status: "error", error: "generic", text };
  // Accept the repair's Danish or English name.
  const categories = cats.data.flatMap((c) => [
    { id: c.id as string, slug: c.slug as string, name: c.name_da as string },
    { id: c.id as string, slug: c.slug as string, name: c.name_en as string },
  ]);
  const { rows, errors, tooMany } = parseModelPriceLines(text, models, categories, CATEGORY_KEYWORDS, {
    findModel,
    normalise,
    parsePriceKr,
  });
  if (tooMany) return { status: "error", error: "tooMany", text };
  if (errors.length) {
    return { status: "error", error: "fixLines", lines: errors.slice(0, 20), more: Math.max(0, errors.length - 20), text };
  }

  const { data, error } = await supabase.rpc("replace_partner_model_prices", {
    p_partner_id: partnerId,
    p_rows: rows.map((r) => ({ model_id: r.modelId, category_id: r.categoryId, variant: r.variant, price_ore: r.priceOre })),
  });
  if (error) {
    console.error("model prices save failed", error.code);
    return { status: "error", error: error.code === "42501" ? "notAllowed" : "generic", text };
  }
  const locale = toLocale(formData.get("locale"));
  revalidatePath(`/${locale}/partner/model-prices`);
  revalidatePath(`/${locale}/partner/services`);
  return { status: "saved", saved: typeof data === "number" ? data : rows.length, text };
}
