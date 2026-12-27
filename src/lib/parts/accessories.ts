// Accessories copied from itsmartsolutions.dk (selfhost/scripts/import-accessories.mjs).
// They share the webshop with the MobileSentrix parts but have their own ids and prices.

/** The accessories' top category. */
export const ACCESSORIES = "acc";

const EN: Record<string, string> = {
  acc: "Accessories", "acc-cases": "Cases", "acc-protection": "Screen protection", "acc-charging": "Chargers",
  "acc-cables": "Cables", "acc-power": "Power banks", "acc-audio": "Audio", "acc-car": "Car accessories",
  "acc-holders": "Holders", "acc-computer": "Computer accessories", "acc-watches": "Watches", "acc-gadgets": "Gadgets",
  "acc-travel": "Travel",
};

/** True for an accessory category or product (supplier) id. */
export const isAccessoryId = (id: string) => id === ACCESSORIES || id.startsWith("acc-");

/** True for an accessory's item number. */
export const isAccessorySku = (sku: string | null | undefined) => /^(EMC|ITS)-/.test(sku ?? "");

/** Categories with the accessory names in English on the English pages (they are stored in Danish). */
export const localNames = <T extends { id: string; name: string }>(cats: T[], locale: string): T[] =>
  locale === "en" ? cats.map((c) => (EN[c.id] ? { ...c, name: EN[c.id] } : c)) : cats;
