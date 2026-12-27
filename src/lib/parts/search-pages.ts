import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { SETTINGS_TAG } from "@/lib/site-settings";
import { createPublicClient } from "@/lib/supabase/public";

// What search engines may see of the webshop. Read as a visitor, so there is
// nothing here until the shop is open.

const ROWS = 1000; // the database answers with at most this many rows

/** Categories with parts for sale; empty while the shop is closed, null when unavailable. */
export async function getIndexableCategories(): Promise<string[] | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  try {
    const ids: string[] = [];
    for (let from = 0; ; from += ROWS) {
      const { data, error } = await createPublicClient().rpc("parts_indexable_categories").order("id").range(from, from + ROWS - 1);
      if (error) return null;
      const rows = (data ?? []) as { id: string }[];
      ids.push(...rows.map((r) => r.id));
      if (rows.length < ROWS) return ids;
    }
  } catch {
    return null;
  }
}

/** The way down to one category (group, brand, series, model); empty when it is not in the shop. */
export async function getCategoryTrail(id: string): Promise<{ id: string; name: string }[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  try {
    const { data } = await createPublicClient().rpc("parts_browse_trail", { p_id: id });
    return ((data ?? []) as { id: string; name: string }[]).map((c) => ({ id: c.id, name: c.name }));
  } catch {
    return [];
  }
}

/** Name and picture of one product as a visitor sees it, for the page title; null when it is not for sale. */
export async function getProductHead(id: string): Promise<{ name: string; image: string | null } | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  try {
    const { data } = await createPublicClient().rpc("parts_product", { p_id: id });
    const p = (data as { name: string; image_url: string | null }[] | null)?.[0];
    return p ? { name: p.name, image: p.image_url } : null;
  } catch {
    return null;
  }
}
