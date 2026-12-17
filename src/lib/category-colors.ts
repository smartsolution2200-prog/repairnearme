// One soft colour per device group and repair type, used everywhere a
// category is shown (menu, home page, /devices, repair lists, parts shop).
// Full class strings so Tailwind keeps them. Icon colours are AA on the soft tile.

export type Tone = {
  /** Soft tile background. */
  soft: string;
  /** Icon / small text colour on the soft tile. */
  icon: string;
  /** Solid fill (white text on it). */
  dot: string;
  /** Border that lights up on hover, for white tiles. */
  edge: string;
};

export const TONES = {
  pink: { soft: "bg-[#fde8ef]", icon: "text-[#c40f4f]", dot: "bg-[#e5195f]", edge: "border-[#e5195f]/25 hover:border-[#e5195f] hover:bg-[#fde8ef]/60" },
  sky: { soft: "bg-[#e2f5fb]", icon: "text-[#0a6680]", dot: "bg-[#0a6680]", edge: "border-[#0a6680]/25 hover:border-[#0a6680] hover:bg-[#e2f5fb]/70" },
  sun: { soft: "bg-[#fff3d1]", icon: "text-[#8a5300]", dot: "bg-[#b45309]", edge: "border-[#b45309]/25 hover:border-[#b45309] hover:bg-[#fff3d1]/70" },
  mint: { soft: "bg-[#e1f5e9]", icon: "text-[#0f7040]", dot: "bg-[#15803d]", edge: "border-[#15803d]/25 hover:border-[#15803d] hover:bg-[#e1f5e9]/70" },
  lilac: { soft: "bg-[#eee8fd]", icon: "text-[#5b2fc4]", dot: "bg-[#6d28d9]", edge: "border-[#6d28d9]/25 hover:border-[#6d28d9] hover:bg-[#eee8fd]/70" },
  peach: { soft: "bg-[#ffebe1]", icon: "text-[#a83a0b]", dot: "bg-[#c2410c]", edge: "border-[#c2410c]/25 hover:border-[#c2410c] hover:bg-[#ffebe1]/70" },
  teal: { soft: "bg-[#dff3f0]", icon: "text-[#0d6158]", dot: "bg-[#0f766e]", edge: "border-[#0f766e]/25 hover:border-[#0f766e] hover:bg-[#dff3f0]/70" },
  stone: { soft: "bg-[#eeeae6]", icon: "text-[#4a4343]", dot: "bg-[#57534e]", edge: "border-[#57534e]/25 hover:border-[#57534e] hover:bg-[#eeeae6]/70" },
} as const satisfies Record<string, Tone>;

export type ToneName = keyof typeof TONES;
const ORDER = Object.keys(TONES) as ToneName[];

/** Fixed colours for the catalogue's known device groups and repair types. */
const BY_KEY: Record<string, ToneName> = {
  // device groups (DeviceGroup.key)
  iphone: "pink", samsung: "sky", ipad: "lilac", macbook: "stone", "apple-watch": "teal",
  huawei: "peach", xiaomi: "sun", oneplus: "pink", google: "mint", oppo: "teal", motorola: "sky", nokia: "lilac",
  // repair types (service category slugs)
  "screen-replacement": "sky", "battery-replacement": "mint", "charging-port": "sun", camera: "lilac",
  speaker: "peach", microphone: "teal", "back-glass": "pink", "water-damage-inspection": "sky",
  "software-troubleshooting": "lilac", "data-recovery-enquiry": "stone", "other-hardware-repair": "stone",
};

/** Stable colour for any key: the fixed one, else one picked from the key's letters. */
export function toneFor(key: string): Tone {
  const k = key.toLowerCase();
  const named = BY_KEY[k];
  if (named) return TONES[named];
  let h = 0;
  for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[ORDER[h % ORDER.length]];
}

/** Colour by position, for lists without stable keys. */
export const toneAt = (i: number): Tone => TONES[ORDER[i % ORDER.length]];
