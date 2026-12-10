import { cookies } from "next/headers";
import type { BookingValues } from "./status";

/** The cart lives in an httpOnly cookie; every item is checked again at checkout. */
export type CartItem = { partnerId: string; values: BookingValues; businessId: string; businessDeviceId: string };
export const CART_MAX = 6;
const NAME = "rnm_cart";

export async function readCart(): Promise<CartItem[]> {
  const raw = (await cookies()).get(NAME)?.value;
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((i): i is CartItem => !!i && typeof i === "object" && typeof i.partnerId === "string" && !!i.values && typeof i.values === "object")
      .slice(0, CART_MAX)
      .map((i) => ({ partnerId: i.partnerId, values: i.values, businessId: String(i.businessId ?? ""), businessDeviceId: String(i.businessDeviceId ?? "") }));
  } catch {
    return [];
  }
}

/** Saves the cart; false when it would not fit in a cookie (about 4 KB). */
export async function writeCart(items: CartItem[]): Promise<boolean> {
  const jar = await cookies();
  if (!items.length) {
    jar.delete(NAME);
    return true;
  }
  const json = JSON.stringify(items.slice(0, CART_MAX));
  if (encodeURIComponent(json).length > 3900) return false;
  jar.set(NAME, json, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  return true;
}
