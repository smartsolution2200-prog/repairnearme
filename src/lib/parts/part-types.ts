/**
 * Part-type filters for the parts shop. MobileSentrix has no part-type
 * categories (the tree ends at the device model), so a type is a set of words
 * of which one must appear in the product name (see parts_catalog_filtered).
 */
export const PART_TYPES = {
  screen: ["lcd assembly", "oled assembly", "digitizer"],
  battery: ["battery"],
  back: ["back glass", "back housing", "back cover"],
  camera: ["camera"],
  charging: ["charging port"],
  small: ["flex", "screw", "bracket", "adhesive", "speaker", "button", "tray", "small parts"],
  protection: ["tempered glass", "protector"],
  tools: ["tool", "screwdriver", "programmer", "mould", "mold", "tester", "opening"],
} as const;

export type PartType = keyof typeof PART_TYPES;

export function toPartType(v: unknown): PartType | null {
  return typeof v === "string" && Object.hasOwn(PART_TYPES, v) ? (v as PartType) : null;
}

/** Quality label read from the product name (MobileSentrix puts it in brackets). */
const QUALITY: { label: string; words: string[]; cls: string }[] = [
  { label: "Original", words: ["genuine oem", "service pack", "(genuine"], cls: "bg-[#0b1530] text-white" },
  { label: "Pulled", words: ["used oem pull", "pulled"], cls: "bg-[#2448d8] text-white" },
  { label: "Refurbished", words: ["refurbished"], cls: "bg-[#15803d] text-white" },
  { label: "Soft OLED", words: ["soft oled", "soft)"], cls: "bg-[#a16207] text-white" },
  { label: "Hard OLED", words: ["hard oled"], cls: "bg-[#c2410c] text-white" },
  { label: "OLED", words: ["oled"], cls: "bg-[#7c3aed] text-white" },
  { label: "In-Cell", words: ["incell", "in-cell"], cls: "bg-[#0f766e] text-white" },
  { label: "Aftermarket", words: ["aftermarket"], cls: "bg-[#475569] text-white" },
];

export function partQuality(name: string): { label: string; cls: string } | null {
  const n = name.toLowerCase();
  const q = QUALITY.find((x) => x.words.some((w) => n.includes(w)));
  return q ? { label: q.label, cls: q.cls } : null;
}
