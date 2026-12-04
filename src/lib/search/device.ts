/**
 * Finds a device model and a repair in what a customer typed, e.g.
 * "iPhone 11 screen replacement" or "samsung s24 batteri 2200". Pure
 * functions (no Next or Supabase imports) so the rules can be unit tested.
 */

export type ModelItem = { id: string; slug: string; name: string; brand: string };

/** Lower case, "+" as "plus", everything else that is not a letter or digit as a space. */
export function normalise(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[^a-z0-9æøå]+/g, " ")
    .trim()} `;
}

const PREFIXES: Record<string, readonly string[]> = {
  samsung: ["galaxy "],
  google: ["google pixel ", "google "],
};

/** The ways a customer may write a model: "Galaxy S24", "S24", "Samsung S24". */
function aliases(m: ModelItem): string[] {
  const full = normalise(m.name).trim();
  const out = new Set([full, `${m.brand} ${full}`]);
  for (const p of PREFIXES[m.brand] ?? []) {
    if (full.startsWith(p)) {
      const short = full.slice(p.length);
      out.add(short);
      out.add(`${m.brand} ${short}`);
      if (p === "google pixel ") out.add(`pixel ${short}`);
    }
  }
  return [...out];
}

/** Words that describe the request rather than a place. */
const FILLER = new Set([
  "repair", "repairs", "reparation", "reparationer", "replacement", "replace", "udskiftning", "skift",
  "fix", "change", "new", "ny", "nyt", "near", "nær", "me", "mig", "in", "i", "på", "pa", "for", "til",
  "my", "min", "mit", "broken", "smadret", "itu", "price", "pris", "priser", "shop", "værksted",
  "and", "og", "the", "a", "en", "et", "of", "af", "with", "med", "cracked", "revnet",
]);

export type ParsedQuery = {
  /** The model found in the text, if any (longest match wins). */
  model: ModelItem | null;
  /** Repair category found by keyword, if any. */
  category: string | null;
  /** What is left to use as an address or postcode; null when nothing is left. */
  place: string | null;
};

/**
 * Splits a free-text search into model, repair and place. Matches whole words
 * only, so "iPhone 11 screen" is the iPhone 11, not the iPhone 11 Pro, and
 * "2200" stays as the postcode.
 */
export function parseDeviceQuery(
  text: string,
  models: readonly ModelItem[],
  categorySlugs: readonly string[],
  /** Repair words per category slug (CATEGORY_KEYWORDS from partners/services). */
  keywords: Readonly<Record<string, readonly string[]>> = {},
): ParsedQuery {
  let rest = normalise(text.slice(0, 200));

  let model: ModelItem | null = null;
  let hit = "";
  for (const m of models) {
    for (const a of aliases(m)) {
      if (a.length > hit.length && rest.includes(` ${a} `)) {
        model = m;
        hit = a;
      }
    }
  }
  if (model) rest = rest.replace(` ${hit} `, " ");
  // A brand on its own ("samsung", "apple") is not a place either.
  if (model) rest = rest.replace(` ${model.brand} `, " ");

  let category: string | null = null;
  let word = "";
  for (const slug of categorySlugs) {
    for (const k of [slug.replace(/-/g, " "), ...(keywords[slug] ?? [])]) {
      const n = normalise(k).trim();
      if (n.length > word.length && rest.includes(` ${n} `)) {
        category = slug;
        word = n;
      }
    }
  }
  if (category) rest = rest.replace(` ${word} `, " ");

  const left = rest.split(" ").filter((w) => w && !FILLER.has(w));
  // Only strip the words if we understood something; otherwise keep the text as typed.
  const place = model || category ? (left.length ? left.join(" ") : null) : text.trim() || null;
  return { model, category, place };
}

/** Finds a model by the exact name or slug picked from the list. */
export function findModel(value: string, models: readonly ModelItem[]): ModelItem | null {
  const n = normalise(value).trim();
  if (!n) return null;
  return (
    models.find((m) => m.slug === value.trim() || normalise(m.name).trim() === n) ??
    parseDeviceQuery(value, models, []).model
  );
}

export type ModelPrice = { category: string; variant: string; priceOre: number };

/** Lowest price per repair for one model, with how many variants it has. */
export function summariseModelPrices(
  rows: readonly ModelPrice[],
): { category: string; fromOre: number; variants: ModelPrice[] }[] {
  const by = new Map<string, ModelPrice[]>();
  for (const r of rows) by.set(r.category, [...(by.get(r.category) ?? []), r]);
  return [...by.entries()].map(([category, variants]) => ({
    category,
    fromOre: Math.min(...variants.map((v) => v.priceOre)),
    variants: [...variants].sort((a, b) => a.priceOre - b.priceOre),
  }));
}
