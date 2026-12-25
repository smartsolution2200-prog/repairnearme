/** Admin catalogue (repair categories and brands): input checks shared by the page and server actions. */
export const CATALOGUE_KINDS = ["categories", "brands"] as const;
export type CatalogueKind = (typeof CATALOGUE_KINDS)[number];
export const CATALOGUE_TABLE: Record<CatalogueKind, "service_categories" | "brands"> = {
  categories: "service_categories",
  brands: "brands",
};

export type CatalogueInput = { nameDa: string; nameEn: string; slug: string; sortOrder: number };
export type CatalogueProblem = "nameDa" | "nameEn" | "slug" | "sortOrder";

const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max + 1);

/** "Skærm & glas" -> "skaerm-glas": the URL-safe id the database accepts (^[a-z0-9]+(-[a-z0-9]+)*$). */
export function toSlug(v: string): string {
  return v
    .toLowerCase()
    .replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export function readCatalogueItem(get: (k: string) => unknown): CatalogueInput {
  const nameDa = text(get("nameDa"), 120);
  const nameEn = text(get("nameEn"), 120);
  const rawSlug = text(get("slug"), 60);
  const order = String(get("sortOrder") ?? "").trim();
  return {
    nameDa,
    nameEn,
    slug: toSlug(rawSlug || nameEn || nameDa),
    sortOrder: /^-?\d{1,6}$/.test(order) ? Number(order) : order === "" ? 0 : NaN,
  };
}

/** Same limits as the database: names 1-120 characters, a slug, a whole sort number. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The extra answers for a repair category: main category, authorisation and search words. */
export function readCategoryExtras(get: (k: string) => unknown): { main_id: string; authorisation: string | null; keywords: string } | null {
  const main = String(get("mainId") ?? "");
  if (!UUID.test(main)) return null;
  const auth = String(get("authorisation") ?? "");
  return {
    main_id: main,
    authorisation: ["el", "vvs", "kloak", "koel"].includes(auth) ? auth : null,
    keywords: text(get("keywords"), 500).slice(0, 500),
  };
}

export function catalogueProblem(c: CatalogueInput, needSlug: boolean): CatalogueProblem | null {
  if (!c.nameDa || c.nameDa.length > 120) return "nameDa";
  if (!c.nameEn || c.nameEn.length > 120) return "nameEn";
  if (needSlug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug)) return "slug";
  if (!Number.isInteger(c.sortOrder)) return "sortOrder";
  return null;
}
