// Accessories copied from itsmartsolutions.dk (selfhost/scripts/import-accessories.mjs).
// They share the webshop with the MobileSentrix parts but have their own ids and prices:
// supplier_id "own-…", item number "ACC-…", categories "tilbehor" and "acc-…".

/** The accessories' top category. */
export const ACCESSORIES = "tilbehor";
export const OWN_PREFIX = "own-";

const EN: Record<string, string> = {
  tilbehor: "Accessories", "acc-cases": "Cases", "acc-protection": "Screen protection", "acc-charging": "Chargers",
  "acc-cables": "Cables and adapters", "acc-power": "Power banks", "acc-audio": "Audio", "acc-car": "Car accessories",
  "acc-holders": "Holders", "acc-computer": "Computer", "acc-watches": "Watches", "acc-gadgets": "Gadgets",
  "acc-travel": "Travel",
};

export const isAccessoryCategory = (id: string) => Object.hasOwn(EN, id);

/** True for a product that is not MobileSentrix's, by its supplier id. */
export const isOwnProduct = (supplierId: string) => supplierId.startsWith(OWN_PREFIX);

/** True for an accessory's item number. */
export const isAccessorySku = (sku: string | null | undefined) => (sku ?? "").startsWith("ACC-");

/** Categories with the accessory names in English on the English pages (they are stored in Danish). */
export const localNames = <T extends { id: string; name: string }>(cats: T[], locale: string): T[] =>
  locale === "en" ? cats.map((c) => (isAccessoryCategory(c.id) ? { ...c, name: EN[c.id] } : c)) : cats;
