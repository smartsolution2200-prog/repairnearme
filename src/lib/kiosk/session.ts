import "server-only";
import { createHash } from "node:crypto";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { createServiceClient } from "@/lib/supabase/service";
import type { KioskStage } from "./codes";

// A kiosk has no login: its app keeps a random key in an httpOnly cookie. The
// database stores only the key's hash, and its kiosk_* functions answer this
// server alone (service role), never a browser.

export const KIOSK_COOKIE = "rnm_kiosk";
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

export type KioskHome = {
  name: string; month_count: number; month_ore: number; unpaid_ore: number;
  items: { reference: string; device: string; customer: string; stage: KioskStage; due_at: string | null; ended: boolean }[];
};

export async function kioskKeyHash(): Promise<string | null> {
  const key = (await cookies()).get(KIOSK_COOKIE)?.value;
  return key ? hashKey(key) : null;
}

/** The kiosk behind a key; null when the key is unknown or switched off, "error" when the database did not answer. */
export async function loadKiosk(hash: string): Promise<KioskHome | null | "error"> {
  // Request-time work: a prefetch of the page must stop here, not cut the query off halfway.
  await io();
  const db = createServiceClient();
  if (!db) return "error";
  const { data, error } = await db.rpc("kiosk_home", { p_key_hash: hash });
  if (error) {
    console.error("kiosk home failed", error.code);
    return "error";
  }
  return (data as KioskHome | null) ?? null;
}
