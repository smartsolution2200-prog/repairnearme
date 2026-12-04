/**
 * The partner's price list per device model as plain text, one price per
 * line: "Model; Repair; Variant; Price", e.g. "iPhone 11; Skærmudskiftning;
 * OLED; 699". The variant may be left out ("iPhone 11; Batteri; 499").
 * Fields are separated by semicolons, tabs or "|", so a spreadsheet can be
 * pasted straight in. Pure functions so the rules can be unit tested.
 */

type ModelItem = { id: string; slug: string; name: string; brand: string };
/** The matching rules come from search/device and partners/services (passed in to keep this file import-free). */
export type Helpers = {
  findModel: (value: string, models: readonly ModelItem[]) => ModelItem | null;
  normalise: (text: string) => string;
  parsePriceKr: (input: unknown) => { ok: true; ore: number | null } | { ok: false };
};

export type PriceCategory = { id: string; slug: string; name: string };
export type ModelPriceRow = { modelId: string; categoryId: string; variant: string; priceOre: number };
export type LineError = { line: number; text: string; reason: "format" | "model" | "repair" | "price" };

/** Most lines one paste may hold (the database accepts up to 20 000). */
export const MAX_LINES = 10000;

function findCategory(
  normalise: Helpers["normalise"],
  value: string,
  categories: readonly PriceCategory[],
  keywords: Readonly<Record<string, readonly string[]>>,
): PriceCategory | null {
  const n = normalise(value).trim();
  if (!n) return null;
  const exact = categories.find((c) => c.slug === value.trim() || normalise(c.name).trim() === n);
  if (exact) return exact;
  let best: PriceCategory | null = null;
  let len = 0;
  for (const c of categories) {
    for (const k of keywords[c.slug] ?? []) {
      const w = normalise(k).trim();
      if (w.length > len && ` ${n} `.includes(` ${w} `)) {
        best = c;
        len = w.length;
      }
    }
  }
  return best;
}

export function parseModelPriceLines(
  text: string,
  models: readonly ModelItem[],
  categories: readonly PriceCategory[],
  keywords: Readonly<Record<string, readonly string[]>>,
  { findModel, normalise, parsePriceKr }: Helpers,
): { rows: ModelPriceRow[]; errors: LineError[]; tooMany: boolean } {
  const lines = text.split(/\r?\n/);
  const rows: ModelPriceRow[] = [];
  const errors: LineError[] = [];
  let count = 0;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    count++;
    if (count > MAX_LINES) return;
    const f = line.split(/\s*[;\t|]\s*/).map((x) => x.trim());
    const err = (reason: LineError["reason"]) => errors.push({ line: i + 1, text: line.slice(0, 120), reason });
    if (f.length < 3 || f.length > 4) return err("format");
    const [m, r] = f;
    const variant = f.length === 4 ? f[2] : "";
    const priceText = f[f.length - 1];
    const model = findModel(m, models);
    if (!model) return err("model");
    const cat = findCategory(normalise, r, categories, keywords);
    if (!cat) return err("repair");
    const price = parsePriceKr(priceText);
    if (!price.ok || price.ore === null) return err("price");
    if (variant.length > 60) return err("format");
    rows.push({ modelId: model.id, categoryId: cat.id, variant, priceOre: price.ore });
  });
  return { rows, errors, tooMany: count > MAX_LINES };
}

/** The saved list as editable lines, in the same format the parser reads. */
export function formatModelPriceLines(
  rows: readonly { modelName: string; categoryName: string; variant: string; priceOre: number }[],
): string {
  const kr = (ore: number) => (ore % 100 === 0 ? String(ore / 100) : (ore / 100).toFixed(2).replace(".", ","));
  return rows
    .map((r) => [r.modelName, r.categoryName, ...(r.variant ? [r.variant] : []), kr(r.priceOre)].join("; "))
    .join("\n");
}
