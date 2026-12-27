import { Link } from "@/i18n/navigation";
import { isAccessorySku } from "@/lib/parts/accessories";
import { toneAt, toneFor } from "@/lib/category-colors";

export type Cat = { id: string; parent_id: string | null; name: string; depth: number; image_url: string | null; children: number };

// Letter tiles keep the category colour; picture tiles stay plain white so the photo stands alone.
export const tone = (i: number, name?: string) => {
  const t = name ? toneFor(name) : toneAt(i);
  return { dot: t.dot, tile: "border-border hover:border-primary" };
};

/** A category with its MobileSentrix picture (brand logo, series or model photo), or a coloured letter. */
export function PictureTile({ c, i, href, small }: { c: Cat; i: number; href: { pathname: "/parts"; query: Record<string, string> }; small?: boolean }) {
  return (
    <Link href={href} className={`group flex h-full flex-col items-center gap-2 rounded-xl border bg-background p-3 text-center text-sm font-semibold text-ink transition-colors ${tone(i, c.name).tile}`}>
      <span className={`grid w-full place-items-center ${small ? "h-16" : "h-24"}`}>
        {c.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.image_url} alt="" loading="lazy" decoding="async" width={96} height={96} className={`max-w-full object-contain ${small ? "max-h-16" : "max-h-24"}`} />
        ) : (
          <span aria-hidden className={`grid h-14 w-14 place-items-center rounded-xl text-2xl font-bold text-white ${tone(i, c.name).dot}`}>{c.name.slice(0, 1)}</span>
        )}
      </span>
      <span className="line-clamp-2 leading-snug">{c.name}</span>
    </Link>
  );
}

/** Stock line on a part: "5 på lager", "10+ på lager", or the plain in/out-of-stock text. */
export function stockLabel(p: { in_stock: boolean; sku?: string | null; quantity?: number | null }, t: (key: "inStock" | "outOfStock" | "stockMany" | "stockQty" | "toOrder", values?: { count: number }) => string) {
  if (!p.in_stock) return t("outOfStock");
  if (isAccessorySku(p.sku)) return t("toOrder"); // the supplier's stock is not known
  const n = p.quantity ?? 0;
  if (n > 10) return t("stockMany");
  return n > 0 ? t("stockQty", { count: n }) : t("inStock");
}
