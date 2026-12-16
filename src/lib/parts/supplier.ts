import "server-only";
import { randomUUID } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { keySecret } from "@/lib/payments/mobilepay";
import { openJson, sealJson } from "@/lib/payments/key-box";
import {
  type SupplierCategory, type SupplierKeys, type SupplierProduct,
  flattenCategories, mapProduct, oauthHeader, parseTokenReply, productRows, signedHeader,
} from "./core";

const PURPOSE = "parts-supplier-keys";

export class SupplierError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Seals the request token between sign-in steps (kept in an httpOnly cookie). */
export function sealRequestToken(t: { key: string; secret: string; locale: string }): string {
  return sealJson(t, keySecret(), "parts-oauth-request");
}

export function openRequestToken(box: string): { key: string; secret: string; locale: string } | null {
  const o = openJson(box, keySecret(), "parts-oauth-request");
  return o?.key && o.secret ? { key: o.key, secret: o.secret, locale: o.locale === "en" ? "en" : "da" } : null;
}

export function sealSupplierKeys(k: SupplierKeys): string {
  return sealJson(Object.fromEntries(Object.entries(k).filter(([, v]) => typeof v === "string" && v)) as Record<string, string>, keySecret(), PURPOSE);
}

/** Keys saved by an admin (sealed), opened with the server secret. Null when missing. */
export async function supplierKeys(): Promise<SupplierKeys | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("parts_credentials_ciphertext");
  if (error || typeof data !== "string") return null;
  const o = openJson(data, keySecret(), PURPOSE);
  return o?.consumerKey && o.consumerSecret ? (o as unknown as SupplierKeys) : null;
}

export async function supplierBase(): Promise<{ base: string; consumerName: string | null }> {
  const db = createServiceClient();
  const { data } = db ? await db.from("parts_shop_settings").select("supplier_base_url, consumer_name").maybeSingle() : { data: null };
  // MOBILESENTRIX_API_URL is only for tests.
  return { base: process.env.MOBILESENTRIX_API_URL || String(data?.supplier_base_url ?? "https://www.mobilesentrix.eu"), consumerName: (data?.consumer_name as string | null) ?? null };
}

async function request(path: string, query: Record<string, string | number> = {}): Promise<unknown> {
  const keys = await supplierKeys();
  if (!keys?.accessToken || !keys.accessTokenSecret) throw new SupplierError("not connected", 401);
  const { base } = await supplierBase();
  const url = new URL(`/api/rest${path}`, base);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { accept: "application/json", authorization: oauthHeader(keys, randomUUID().replace(/-/g, "")) };
  if (keys.msToken) headers["ms-token"] = keys.msToken;
  const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const body = await res.text();
  let json: unknown = null;
  try {
    json = body ? JSON.parse(body) : null;
  } catch {
    throw new SupplierError(res.status === 403 ? "blocked before the API (Cloudflare): ask MobileSentrix for the ms-token" : `not JSON (${res.status})`, res.status || 502);
  }
  if (!res.ok) throw new SupplierError(`${path.split("/")[1]}: ${res.status}`, res.status);
  return json;
}

async function oauthPost(path: string, keys: SupplierKeys, token: { key: string; secret: string } | null, extra: Record<string, string>) {
  const { base } = await supplierBase();
  const url = new URL(path, base).toString();
  const headers: Record<string, string> = {
    accept: "application/json, application/x-www-form-urlencoded",
    authorization: signedHeader("POST", url, keys.consumerKey, keys.consumerSecret, token, extra, randomUUID().replace(/-/g, "")),
  };
  if (keys.msToken) headers["ms-token"] = keys.msToken;
  const res = await fetch(url, { method: "POST", headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const body = await res.text();
  const t = res.ok ? parseTokenReply(body) : null;
  if (!t) throw new SupplierError(`${path}: ${res.status} ${body.replace(/oauth_token_secret=[^&]*/g, "").slice(0, 120)}`, res.status || 502);
  return t;
}

/** Step 1: a request token, and the MobileSentrix page where the admin signs in. */
export async function startSignIn(callback: string): Promise<{ url: string; token: { key: string; secret: string } }> {
  const keys = await supplierKeys();
  if (!keys) throw new SupplierError("no keys", 400);
  const token = await oauthPost("/oauth/initiate", keys, null, { oauth_callback: callback });
  const { base } = await supplierBase();
  const u = new URL("/oauth/authorize", base);
  u.searchParams.set("oauth_token", token.key);
  return { url: u.toString(), token };
}

/** Step 3: trades the signed-in request token for an access token and secret. */
export async function exchangeTokens(request: { key: string; secret: string }, oauthVerifier: string): Promise<{ accessToken: string; accessTokenSecret: string }> {
  const keys = await supplierKeys();
  if (!keys) throw new SupplierError("no keys", 400);
  const t = await oauthPost("/oauth/token", keys, request, { oauth_verifier: oauthVerifier });
  return { accessToken: t.key, accessTokenSecret: t.secret };
}

/**
 * The category tree. MobileSentrix returns one level per call
 * (/categories, then /categories/<id> for each has_children), so we walk it
 * a few levels deep, 4 calls at a time. Under the categories the admin
 * ticked we go `deeper` levels further, down to the exact models
 * (Replacement Parts > Apple > iPhone > iPhone 15 Pro).
 */
export async function fetchCategories(maxDepth = 3, selected: Set<string> = new Set(), deeper = 1, cap = 6000): Promise<SupplierCategory[]> {
  const all = flattenCategories(await request("/categories"));
  const seen = new Set(all.map((c) => c.id));
  const sold = new Set(all.filter((c) => selected.has(c.id)).map((c) => c.id));
  let queue = all.filter((c) => c.hasChildren);
  for (let depth = 1; depth < maxDepth + deeper && queue.length && all.length < cap; depth++) {
    if (depth >= maxDepth) queue = queue.filter((c) => sold.has(c.id));
    const next: SupplierCategory[] = [];
    for (let i = 0; i < queue.length; i += 4) {
      const replies = await Promise.all(queue.slice(i, i + 4).map(async (c) => flattenCategories(await request(`/categories/${encodeURIComponent(c.id)}`), c.id, depth)));
      for (const kids of replies) {
        for (const k of kids) {
          if (seen.has(k.id)) continue;
          seen.add(k.id);
          all.push({ ...k, position: all.length });
          if (selected.has(k.id) || (k.parentId && sold.has(k.parentId))) sold.add(k.id);
          if (k.hasChildren) next.push(k);
        }
      }
    }
    queue = next;
  }
  return all;
}

const PAGE = 100;

/** All products of one category, page by page (stops on a short or repeated page). */
export async function fetchCategoryProducts(categoryId: string): Promise<SupplierProduct[]> {
  const out = new Map<string, SupplierProduct>();
  for (let page = 1; page <= 200; page++) {
    let rows: unknown[];
    try {
      rows = productRows(await request("/products", { category_id: categoryId, page, limit: PAGE }));
    } catch (e) {
      // Past the last page the API answers 400: keep what was read so far.
      if (page > 1 && e instanceof SupplierError && e.status === 400) break;
      throw e;
    }
    const before = out.size;
    for (const r of rows) {
      const p = mapProduct(r);
      if (p) out.set(p.supplierId, { ...p, categoryIds: [...new Set([...p.categoryIds, categoryId])] });
    }
    if (rows.length < PAGE || out.size === before) break;
  }
  return [...out.values()];
}

/** One product, read live (stock and price right before a customer pays). */
export async function fetchProduct(supplierId: string): Promise<SupplierProduct | null> {
  const rows = productRows(await request(`/products/${encodeURIComponent(supplierId)}`));
  return rows.map(mapProduct).find((p) => p?.supplierId === supplierId) ?? null;
}
