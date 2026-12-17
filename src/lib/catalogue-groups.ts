// Device groups for "What should we repair?" (iPhone, Samsung, iPad, ...).
// Built from the catalogue only: a group exists when active models exist.

export type GroupModel = {
  id: string;
  slug: string;
  name: string;
  series: string | null;
  brand: string;
  deviceType: string;
};

export type DeviceGroup = {
  /** URL key, e.g. "iphone", "ipad", "samsung", "samsung-tablet". */
  key: string;
  label: string;
  brand: string;
  deviceType: string;
  /** Picture of the newest model in the group that has one. */
  image: string | null;
  models: GroupModel[];
};

const APPLE_LABELS: Record<string, { key: string; label: string }> = {
  smartphone: { key: "iphone", label: "iPhone" },
  ipad: { key: "ipad", label: "iPad" },
  tablet: { key: "ipad", label: "iPad" },
  laptop: { key: "macbook", label: "MacBook" },
  smartwatch: { key: "apple-watch", label: "Apple Watch" },
};

/** Groups shown first, in this order; the rest follow catalogue order. */
const FIRST = ["iphone", "samsung", "ipad", "macbook"];

function groupOf(m: GroupModel, brandNames: ReadonlyMap<string, string>, typeNames: ReadonlyMap<string, string>) {
  if (m.brand === "apple" && APPLE_LABELS[m.deviceType]) return APPLE_LABELS[m.deviceType];
  const brand = brandNames.get(m.brand) ?? m.brand;
  if (m.deviceType === "smartphone") return { key: m.brand, label: brand };
  // "Other brands" groups are named by the device type alone, e.g. "Laptops".
  if (m.brand === "other") return { key: `${m.brand}-${m.deviceType}`, label: typeNames.get(m.deviceType) ?? m.deviceType };
  return { key: `${m.brand}-${m.deviceType}`, label: `${brand} ${(typeNames.get(m.deviceType) ?? m.deviceType).toLowerCase()}` };
}

/**
 * Groups models (already in catalogue order, newest first per series) by
 * brand and device type. `images` is keyed "brand/model-slug".
 */
export function groupModels(
  models: readonly GroupModel[],
  images: ReadonlyMap<string, string>,
  brandNames: ReadonlyMap<string, string> = new Map(),
  typeNames: ReadonlyMap<string, string> = new Map(),
): DeviceGroup[] {
  const groups = new Map<string, DeviceGroup>();
  for (const m of models) {
    const { key, label } = groupOf(m, brandNames, typeNames);
    let g = groups.get(key);
    if (!g) {
      g = { key, label, brand: m.brand, deviceType: m.deviceType, image: null, models: [] };
      groups.set(key, g);
    }
    g.models.push(m);
    g.image ??= images.get(`${m.brand}/${m.slug}`) ?? null;
  }
  const all = [...groups.values()];
  const rank = (g: DeviceGroup) => {
    const i = FIRST.indexOf(g.key);
    return i === -1 ? FIRST.length + all.indexOf(g) : i;
  };
  return all.sort((a, b) => rank(a) - rank(b));
}
