import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import PartAdminBar, { type PartAdminLabels } from "@/components/admin/PartAdminBar";
import { formatKr } from "@/lib/partners/services";
import { belowCost, oreToField, type PartOverride } from "@/lib/parts/price";
import { createClient } from "@/lib/supabase/server";

const KEYS = ["bar", "hide", "show", "hidden", "manual", "edit", "price", "trade", "tradeHelp", "save", "auto", "working", "bad", "failed", "belowCost", "rename", "nameLabel", "saveName", "resetName", "renamed", "badName"] as const;

/**
 * Admins only: hidden flag and manual price for these parts, as a map.
 * Empty for everyone else (parts_shop_settings is only readable by admins,
 * and admin_part_overrides refuses anyone else).
 */
export async function partOverrides(ids: string[]): Promise<{ vatBp: number; byId: Map<string, PartOverride> }> {
  const none = { vatBp: 0, byId: new Map<string, PartOverride>() };
  if (!ids.length) return none;
  const supabase = await createClient();
  const { data: own } = await supabase.from("parts_shop_settings").select("vat_bp").maybeSingle();
  if (!own) return none;
  const { data } = await supabase.rpc("admin_part_overrides", { p_ids: ids });
  return { vatBp: own.vat_bp as number, byId: new Map(((data ?? []) as PartOverride[]).map((o) => [o.id, o])) };
}

/** The admin bar for one part, with its texts. */
export async function PartAdmin({ o, locale, vatBp }: { o: PartOverride; locale: Locale; vatBp: number }) {
  const t = await getTranslations({ locale, namespace: "AdminParts.part" });
  const labels = Object.fromEntries(KEYS.map((k) => [k, t(k)])) as PartAdminLabels;
  const kr = (v: number | null) => (v == null ? "–" : formatKr(v, locale));
  return (
    <PartAdminBar id={o.id} name={o.name} locale={locale} hidden={o.hidden} labels={labels}
      price={oreToField(o.price_ore)} trade={oreToField(o.trade_price_ex_ore)}
      title={o.title ?? ""} original={o.title && o.original_name ? t("originalName", { name: o.original_name }) : ""}
      info={t("info", { auto: kr(o.auto_ore), cost: kr(o.cost_ore) })} low={belowCost(o, vatBp)} />
  );
}
