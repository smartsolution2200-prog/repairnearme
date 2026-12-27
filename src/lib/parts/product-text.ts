// Texts and facts for a product page. Only what the supplier's data or the
// product's own name says is shown; nothing is guessed. No imports: unit-tested.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", deg: "°", reg: "®", trade: "™" };

/**
 * A supplier's HTML description as plain lines. Lines about warranty are left
 * out (that is the supplier's promise to the shop, not to the customer), and
 * so are lines that only repeat the name.
 */
export function plainDescription(html: string | null, name: string): string {
  if (!html) return "";
  const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const seen = new Set([bare(name)]);
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/\{\{[\s\S]*?\}\}/g, " ").replace(/\s+/g, " ")
    .replace(/<\/?(li|p|br|div|ul|ol|tr|h[1-6])\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    })
    .split("\n").map((l) => l.replace(/\s+/g, " ").replace(/^[\s•·*-]+/, "").trim())
    .filter((l) => {
      const key = bare(l);
      if (key.length < 3 || seen.has(key) || /warrant/i.test(l)) return false;
      seen.add(key);
      return true;
    })
    .join("\n").slice(0, 3900);
}

export type Fact = { key: "fits" | "color" | "length" | "power" | "capacity" | "connectors" | "size"; value: string };

const COLORS = ["Black", "White", "Blue", "Red", "Green", "Pink", "Purple", "Yellow", "Orange", "Grey", "Gray", "Silver", "Gold", "Brown", "Beige", "Transparent", "Clear", "Titanium", "Graphite", "Lavender", "Mint", "Navy"];
const COLOR_DA: Record<string, string> = { Black: "Sort", White: "Hvid", Blue: "Blå", Red: "Rød", Green: "Grøn", Pink: "Lyserød", Purple: "Lilla", Yellow: "Gul", Orange: "Orange", Grey: "Grå", Gray: "Grå", Silver: "Sølv", Gold: "Guld", Brown: "Brun", Beige: "Beige", Transparent: "Gennemsigtig", Clear: "Gennemsigtig", Titanium: "Titanium", Graphite: "Grafit", Lavender: "Lavendel", Mint: "Mint", Navy: "Marineblå" };
const DEVICE = /\b(?:iPhone (?:\d{1,2}e?|XR|XS|X|SE|Air)\b(?: ?(?:Pro Max|Pro|Plus|Mini|Max)\b)?|Galaxy (?:Z (?:Flip|Fold) ?\d*|Tab [A-Z]?\d+\w*|Watch ?\d*|[A-Z]{1,2}\d+\w*)(?: (?:Ultra|Plus|FE|5G|4G)\b)*|Pixel \d+\w*(?: (?:Pro|XL)\b)*|iPad(?: (?:Pro|Air|Mini)\b)?|AirPods(?: (?:Pro|Max)\b)?)/gi;
const CONNECTORS: [RegExp, string][] = [[/usb-?c\b/i, "USB-C"], [/usb-?a\b/i, "USB-A"], [/lightning/i, "Lightning"], [/micro-?usb/i, "Micro-USB"], [/hdmi/i, "HDMI"], [/displayport|display port/i, "DisplayPort"], [/3[.,]5 ?mm/i, "3,5 mm"], [/magsafe/i, "MagSafe"]];

const uniq = (a: string[]) => [...new Map(a.map((x) => [x.toLowerCase(), x])).values()];

/** The devices named in full, or nothing when the name goes on with more models ("iPhone 15, 16, 17"): half a list would mislead. */
function devices(name: string): string {
  const found = [...name.matchAll(DEVICE)];
  const cut = found.some((m) => {
    const rest = name.slice(m.index + m[0].length).match(/^\s*(?:[/,&+-]|and\b|og\b)\s*(.*)$/i)?.[1];
    return rest !== undefined && /^(?:\d|pro\b|plus\b|max\b|mini\b|air\b|ultra\b|x[rs]?\b|se\b|[a-z]{1,2}\d)/i.test(rest);
  });
  return cut ? "" : uniq(found.map((m) => m[0].trim())).join(", ");
}

/** What a spare part fits, word for word from its name: everything after "For", without the quality in brackets. */
export function partFits(name: string): string | null {
  const after = name.match(/\bfor\s+(.+)$/i)?.[1];
  return after?.replace(/\s*\([^)]*\b(?:oem|aftermarket|pull|refurb\w*|premium|grade|genuine|service pack|incell|soft|hard)\b[^)]*\)/gi, "").trim() || null;
}

/** Facts that are written in the product's name (length, power, colour, connectors, device). */
export function factsFromName(name: string, locale: string): Fact[] {
  const out: Fact[] = [];
  const add = (key: Fact["key"], value: string | undefined) => { if (value) out.push({ key, value }); };
  const num = (v: string) => (locale === "da" ? v.replace(".", ",") : v.replace(",", "."));
  add("fits", devices(name));
  const color = COLORS.filter((c) => new RegExp(`\\b${c}\\b`, "i").test(name));
  add("color", uniq(color.map((c) => (locale === "da" ? COLOR_DA[c] : c))).join(", "));
  add("connectors", CONNECTORS.filter(([re]) => re.test(name)).map(([, l]) => (locale === "da" ? l : l.replace(",", "."))).join(", "));
  const length = name.match(/\b(\d+(?:[.,]\d+)?) ?(cm|m|meter)\b/i);
  add("length", length ? `${num(length[1])} ${length[2].toLowerCase() === "cm" ? "cm" : "m"}` : undefined);
  const power = name.match(/\b(\d+(?:[.,]\d+)?) ?w\b/i);
  add("power", power ? `${num(power[1])} W` : undefined);
  const capacity = name.match(/\b(\d{1,3}(?:[.,]\d{3})|\d{3,6}) ?mah\b/i);
  add("capacity", capacity ? `${Number(capacity[1].replace(/[.,]/, "")).toLocaleString(locale === "da" ? "da-DK" : "en-GB")} mAh` : undefined);
  return out;
}
