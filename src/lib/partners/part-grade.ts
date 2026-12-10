/**
 * Part quality tiers for the customer-facing price list. The shop's own part
 * name (partner_model_prices.variant) is always shown; this only adds a tier
 * badge when the name clearly says which kind of part it is. Pure function,
 * unit tested. "Original" wins over other words, and a name we do not
 * recognise gets no tier, so a compatible part is never shown as original.
 */
export type PartGrade = "essential" | "smart" | "premium";

const ORIGINAL = /\b(original|orig|oem|genuine|service ?pack|apple ?original)\b/i;
const NOT_ORIGINAL = /\b(not|non|ikke|uden)[ -]?(original|orig|oem)\b|\bcopy|\bkopi|\breplica|\bcompatible|\bkompatibel/i;
const SMART = /\b(soft ?oled|hard ?oled|oled|amoled|premium|high ?quality|hq)\b/i;
const ESSENTIAL = /\b(incell|in-cell|lcd|tft|standard|aftermarket|compatible|kompatibel|copy|kopi|budget)\b/i;

export function partGrade(variant: string | null | undefined): PartGrade | null {
  const v = (variant ?? "").trim();
  if (!v) return null;
  if (ORIGINAL.test(v) && !NOT_ORIGINAL.test(v)) return "premium";
  if (SMART.test(v)) return "smart";
  if (ESSENTIAL.test(v)) return "essential";
  return null;
}
