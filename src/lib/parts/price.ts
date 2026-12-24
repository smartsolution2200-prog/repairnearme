/**
 * Reads a price in kroner typed by a person and returns øre.
 * Danish and English ways of writing both work: "59", "59,50", "59.50",
 * "1.299", "1.299,50". Blank is null (no manual price); anything unclear,
 * or outside 1 to 100,000 kr, is "bad".
 */
export function parseKr(value: unknown): number | null | "bad" {
  const s = String(value ?? "").replace(/\s/g, "").replace(/kr\.?$/i, "");
  if (!s) return null;
  let plain: string;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) plain = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+([.,]\d{1,2})?$/.test(s)) plain = s.replace(",", ".");
  else return "bad";
  const ore = Math.round(Number(plain) * 100);
  return ore >= 100 && ore <= 10_000_000 ? ore : "bad";
}

/** Øre as typed in the price field: 5950 -> "59,50", 5900 -> "59". */
export function oreToField(ore: number | null | undefined): string {
  if (ore == null) return "";
  return ore % 100 ? (ore / 100).toFixed(2).replace(".", ",") : String(ore / 100);
}

/** One row of admin_part_overrides. */
export type PartOverride = {
  id: string; sku: string | null; name: string; hidden: boolean;
  price_ore: number | null; trade_price_ex_ore: number | null;
  auto_ore: number | null; cost_ore: number | null; total_count: number;
  /** Own name set by an admin, and MobileSentrix's name to go back to. */
  title?: string | null; original_name?: string | null;
};

/** True when a manual price is lower than what the part costs us (compared without VAT for trade). */
export function belowCost(o: Pick<PartOverride, "price_ore" | "trade_price_ex_ore" | "cost_ore">, vatBp: number): boolean {
  if (o.cost_ore == null) return false;
  const tradeIncl = o.trade_price_ex_ore == null ? null : (o.trade_price_ex_ore * (10000 + vatBp)) / 10000;
  return (o.price_ore != null && o.price_ore < o.cost_ore) || (tradeIncl != null && tradeIncl < o.cost_ore);
}
