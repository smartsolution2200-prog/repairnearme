import { cacheLife, cacheTag } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";

export const SETTINGS_TAG = "site-settings";
export const SETTING_KEYS = [
  "support_email", "support_phone", "bookings_paused",
  "announcement_da", "announcement_en",
  "hero_title_da", "hero_title_en", "hero_subtitle_da", "hero_subtitle_en",
  "job_reply_hours", "job_step_hours", "task_match_km",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** True when the parts shop is published (checked as a visitor, so an admin preview does not count). */
export async function isPartsShopPublished(): Promise<boolean> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  try {
    const { data } = await createPublicClient().rpc("parts_shop_public");
    return !!(data as { ready: boolean }[] | null)?.[0]?.ready;
  } catch {
    return false;
  }
}

/** Admin-edited settings and website texts (site_settings); empty on error. */
export async function getSiteSettings(): Promise<Partial<Record<SettingKey, string>>> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  try {
    const { data, error } = await createPublicClient().from("site_settings").select("key, value");
    if (!error && data) return Object.fromEntries(data.map((r) => [r.key as string, r.value as string]));
  } catch {
    // fall through
  }
  return {};
}
