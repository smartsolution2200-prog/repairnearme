// Parts cart: kept in the browser only (localStorage), as product ids and
// quantities. Prices are never stored here: the order page reads them again
// from the database, and parts_place_order prices the order itself.

export type CartLine = { id: string; qty: number };

export const CART_KEY = "rnm-parts-cart";
export const CART_EVENT = "rnm-parts-cart";
/** Set by the server after an order from the cart was placed; the browser then empties the cart. */
export const CART_DONE_COOKIE = "rnm_parts_cart_done";
export const MAX_LINES = 30;
export const MAX_QTY = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const clampQty = (n: unknown) => Math.min(MAX_QTY, Math.max(1, Math.floor(Number(n)) || 1));

/** Clean a list: valid ids only, one line per product, 1..20 each, at most 30 lines. */
export function cleanCart(lines: unknown): CartLine[] {
  if (!Array.isArray(lines)) return [];
  const out = new Map<string, number>();
  for (const l of lines) {
    const id = typeof l === "object" && l !== null ? (l as { id?: unknown }).id : null;
    if (typeof id !== "string" || !UUID.test(id)) continue;
    out.set(id, clampQty((out.get(id) ?? 0) + clampQty((l as { qty?: unknown }).qty)));
  }
  return [...out].slice(0, MAX_LINES).map(([id, qty]) => ({ id, qty }));
}

/** "id:qty,id:qty" (the order page's ?cart= value and the form's items field). */
export function encodeCart(lines: CartLine[]): string {
  return cleanCart(lines).map((l) => `${l.id}:${l.qty}`).join(",");
}

export function decodeCart(value: unknown): CartLine[] {
  if (typeof value !== "string") return [];
  return cleanCart(value.slice(0, 2000).split(",").map((part) => {
    const [id, qty] = part.split(":");
    return { id, qty };
  }));
}

export function readCart(): CartLine[] {
  try {
    return cleanCart(JSON.parse(window.localStorage.getItem(CART_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function writeCart(lines: CartLine[]): void {
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(cleanCart(lines)));
  } catch {
    // Private mode or storage full: the cart simply does not persist.
  }
  window.dispatchEvent(new Event(CART_EVENT));
}
