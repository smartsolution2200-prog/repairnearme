import { Link } from "@/i18n/navigation";

export type Cat = { id: string; parent_id: string | null; name: string; depth: number; image_url: string | null; children: number };

// Colours for the device tiles (solid, no blur or glow; AA contrast on white text).
export const TONES = [
  { dot: "bg-[#2448d8]", tile: "border-[#2448d8]/25 hover:border-[#2448d8] hover:bg-[#2448d8]/5" },
  { dot: "bg-[#0f766e]", tile: "border-[#0f766e]/25 hover:border-[#0f766e] hover:bg-[#0f766e]/5" },
  { dot: "bg-[#7c3aed]", tile: "border-[#7c3aed]/25 hover:border-[#7c3aed] hover:bg-[#7c3aed]/5" },
  { dot: "bg-[#c2410c]", tile: "border-[#c2410c]/25 hover:border-[#c2410c] hover:bg-[#c2410c]/5" },
  { dot: "bg-[#be185d]", tile: "border-[#be185d]/25 hover:border-[#be185d] hover:bg-[#be185d]/5" },
  { dot: "bg-[#15803d]", tile: "border-[#15803d]/25 hover:border-[#15803d] hover:bg-[#15803d]/5" },
] as const;
export const tone = (i: number) => TONES[i % TONES.length];

/** A category with its MobileSentrix picture (brand logo, series or model photo), or a coloured letter. */
export function PictureTile({ c, i, href, small }: { c: Cat; i: number; href: { pathname: "/parts"; query: Record<string, string> }; small?: boolean }) {
  return (
    <Link href={href} className={`group flex h-full flex-col items-center gap-2 rounded-xl border bg-background p-3 text-center text-sm font-semibold text-ink transition-colors ${tone(i).tile}`}>
      <span className={`grid w-full place-items-center ${small ? "h-16" : "h-24"}`}>
        {c.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.image_url} alt="" loading="lazy" decoding="async" className={`max-w-full object-contain ${small ? "max-h-16" : "max-h-24"}`} />
        ) : (
          <span aria-hidden className={`grid h-14 w-14 place-items-center rounded-xl text-2xl font-bold text-white ${tone(i).dot}`}>{c.name.slice(0, 1)}</span>
        )}
      </span>
      <span className="line-clamp-2 leading-snug">{c.name}</span>
    </Link>
  );
}

/** Stock line on a part: "5 på lager", "10+ på lager", or the plain in/out-of-stock text. */
export function stockLabel(p: { in_stock: boolean; quantity?: number | null }, t: (key: "inStock" | "outOfStock" | "stockMany" | "stockQty", values?: { count: number }) => string) {
  if (!p.in_stock) return t("outOfStock");
  const n = p.quantity ?? 0;
  if (n > 10) return t("stockMany");
  return n > 0 ? t("stockQty", { count: n }) : t("inStock");
}
