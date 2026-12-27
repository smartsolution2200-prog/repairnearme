import { createHmac } from "node:crypto";

/**
 * MobileSentrix helpers without server dependencies (unit-tested).
 *
 * MobileSentrix runs a Magento 1 style REST API at <base>/api/rest/... with
 * OAuth 1.0a. The consumer key/secret come with the API account; the access
 * token/secret come from the standard 3-step sign-in: /oauth/initiate (request
 * token), /oauth/authorize (the admin signs in at MobileSentrix and is sent
 * back to our callback with oauth_verifier), /oauth/token (access token).
 * Some accounts also get an "ms-token" header value for their Cloudflare.
 * Their documentation is only given to approved accounts, so the field names
 * below follow the shapes seen in practice and are read defensively.
 */

export type SupplierKeys = {
  consumerKey: string;
  consumerSecret: string;
  accessToken?: string;
  accessTokenSecret?: string;
  msToken?: string;
};

export type SupplierProduct = {
  supplierId: string;
  sku: string | null;
  name: string;
  costCents: number | null;
  inStock: boolean;
  quantity: number | null;
  categoryIds: string[];
  manufacturer: string | null;
  model: string | null;
  imageUrl: string | null;
  /** The supplier's text as it came (HTML); see plainDescription. */
  descriptionHtml: string | null;
  details: { color?: string; grade?: string; size?: string; apn?: string };
};

export type SupplierCategory = { id: string; parentId: string | null; name: string; depth: number; position: number; hasChildren: boolean; imageUrl?: string | null };

export function oauthEncode(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** OAuth 1.0a header with the PLAINTEXT signature (sent over HTTPS only). */
export function oauthHeader(k: SupplierKeys, nonce: string, now: number = Date.now()): string {
  const params: Record<string, string> = {
    oauth_consumer_key: k.consumerKey,
    oauth_token: k.accessToken ?? "",
    oauth_signature_method: "PLAINTEXT",
    oauth_signature: `${oauthEncode(k.consumerSecret)}&${oauthEncode(k.accessTokenSecret ?? "")}`,
    oauth_timestamp: Math.floor(now / 1000).toString(),
    oauth_nonce: nonce,
    oauth_version: "1.0",
  };
  return "OAuth " + Object.entries(params).map(([a, b]) => `${oauthEncode(a)}="${oauthEncode(b)}"`).join(", ");
}

/**
 * Standard OAuth 1.0a HMAC-SHA1 header (RFC 5849), used for the sign-in steps
 * /oauth/initiate and /oauth/token. `extra` holds oauth_callback / oauth_verifier.
 */
export function signedHeader(
  method: string, url: string, consumerKey: string, consumerSecret: string,
  token: { key: string; secret: string } | null, extra: Record<string, string>, nonce: string, now: number = Date.now(),
): string {
  const oauth: Record<string, string> = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(now / 1000).toString(),
    oauth_version: "1.0",
    ...(token ? { oauth_token: token.key } : {}),
    ...extra,
  };
  const u = new URL(url);
  const params: [string, string][] = [...Object.entries(oauth), ...u.searchParams.entries()];
  const norm = params.map(([k, v]) => [oauthEncode(k), oauthEncode(v)]).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`).join("&");
  const baseUrl = `${u.protocol}//${u.host}${u.pathname}`;
  const base = [method.toUpperCase(), oauthEncode(baseUrl), oauthEncode(norm)].join("&");
  const key = `${oauthEncode(consumerSecret)}&${oauthEncode(token?.secret ?? "")}`;
  oauth.oauth_signature = createHmac("sha1", key).update(base).digest("base64");
  return "OAuth " + Object.entries(oauth).map(([a, b]) => `${oauthEncode(a)}="${oauthEncode(b)}"`).join(", ");
}

/** oauth_token=...&oauth_token_secret=... (form encoded, sometimes JSON). */
export function parseTokenReply(body: string): { key: string; secret: string } | null {
  let o: Record<string, unknown> = {};
  try {
    o = JSON.parse(body) as Record<string, unknown>;
  } catch {
    o = Object.fromEntries(new URLSearchParams(body.trim()));
  }
  const key = typeof o.oauth_token === "string" ? o.oauth_token : "";
  const secret = typeof o.oauth_token_secret === "string" ? o.oauth_token_secret : "";
  return key && secret ? { key, secret } : null;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);

function text(r: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return null;
}

function num(r: Record<string, unknown>, keys: string[]): number | null {
  const t = text(r, keys);
  if (t === null) return null;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const IMAGE_HOSTS = /(^|\.)mobilesentrix\.(com|eu)$/;

/** Only https pictures from MobileSentrix's own hosts. */
export function safeImageUrl(v: string | null): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && IMAGE_HOSTS.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** One product from the API, or null when it has no usable id or name. */
export function mapProduct(v: unknown): SupplierProduct | null {
  const r = rec(v);
  const supplierId = text(r, ["product_id", "entity_id", "id"]);
  const name = text(r, ["title", "name"]);
  if (!supplierId || !ID.test(supplierId) || !name) return null;
  // customer_price = our own (account) price; MobileSentrix .eu prices are EUR ex VAT.
  const currency = text(r, ["display_currency"]);
  const price = currency && currency.toUpperCase() !== "EUR" ? null
    : num(r, ["customer_price", "final_price_without_tax", "price", "final_price"]);
  const quantity = num(r, ["in_stock_qty", "quantity", "qty", "stock_qty"]);
  const flag = text(r, ["is_in_stock", "in_stock", "stock_status"]);
  const status = text(r, ["status"]);
  const off = [false, 0, "0", "false"].includes(r.is_saleable as never) || (status !== null && status !== "1");
  const inStock = !off && (quantity !== null ? quantity > 0 : flag !== null && ["1", "true", "in_stock", "instock"].includes(flag.toLowerCase()));
  const cats = r.category_ids;
  const categoryIds = (Array.isArray(cats) ? cats.map(String) : typeof cats === "string" ? cats.split(/[,\s]|\[:ATTR:\]/) : [])
    .map((s) => s.trim()).filter((s) => ID.test(s));
  return {
    supplierId,
    sku: text(r, ["sku", "product_code"])?.slice(0, 100) ?? null,
    name: name.slice(0, 300),
    costCents: price !== null && price > 0 ? Math.round(price * 100) : null,
    inStock,
    quantity: quantity !== null ? Math.max(0, Math.floor(quantity)) : null,
    categoryIds,
    manufacturer: text(r, ["manufacturer_text", "device_manufacturer_text", "manufacturer"])?.slice(0, 100) ?? null,
    model: (Array.isArray(r.model_text) ? r.model_text.map(String).join(", ") : text(r, ["model_text", "device_model_text"]))?.slice(0, 200) || null,
    imageUrl: safeImageUrl(text(r, ["image_link", "image_url", "default_image", "image"])),
    descriptionHtml: text(r, ["description"]),
    details: Object.fromEntries(Object.entries({
      color: text(r, ["device_color_text", "color_text"]), grade: text(r, ["device_grade_text"]), size: text(r, ["device_size_text"]), apn: text(r, ["apn"]),
    }).filter(([, v]) => v).map(([k, v]) => [k, v!.slice(0, 200)])),
  };
}

/** The API's product list in any of its shapes: {data: [...]}, {data: {items}}, or a keyed object. */
export function productRows(payload: unknown): unknown[] {
  const p = rec(payload);
  const data = "data" in p ? p.data : payload;
  const d = rec(data);
  if (Array.isArray(data)) return data;
  if (d.entity_id || d.product_id) return [data];
  if (Array.isArray(d.items)) return d.items;
  return list(data);
}

/**
 * Flattens a category reply. Nested children (children / children_data) are
 * followed; MobileSentrix .eu instead returns one level per call with a
 * has_children flag, so `parent`/`depth` say where this reply sits in the tree.
 */
export function flattenCategories(payload: unknown, parent: string | null = null, baseDepth = 0): SupplierCategory[] {
  const out: SupplierCategory[] = [];
  const seen = new Set<string>();
  const p = rec(payload);
  const data = "data" in p ? p.data : payload;
  const d = rec(data);
  const visit = (values: unknown, parent: string | null, depth: number) => {
    if (depth > 12) return;
    for (const v of list(values)) {
      const r = rec(v);
      const id = text(r, ["category_id", "entity_id", "id"]);
      const name = text(r, ["title", "name"]);
      if (!id || !ID.test(id) || !name || seen.has(id)) continue;
      seen.add(id);
      if (["0", "false"].includes(String(r.is_active ?? "1"))) continue;
      out.push({ id, parentId: parent ?? text(r, ["parent_id"]), name: name.slice(0, 200), depth, position: out.length, hasChildren: r.has_children === true || r.has_children === "1", imageUrl: safeImageUrl(text(r, ["image_url", "image"])) });
      const kids = r.children ?? r.children_data ?? r.categories;
      if (kids && typeof kids === "object") visit(kids, id, depth + 1);
    }
  };
  visit(d.items ?? (d.id || d.category_id || d.entity_id ? [data] : data), parent, baseDepth);
  return out;
}
