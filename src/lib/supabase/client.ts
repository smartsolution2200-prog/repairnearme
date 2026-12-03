import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseEnv } from "./env";

/**
 * Supabase client for Client Components (runs in the browser).
 * Uses only the public URL and anon key. Data access is protected by
 * Row Level Security in the database, never by hiding data in the UI.
 */
export function createClient() {
  const { url, anonKey } = getSupabaseEnv();
  return createBrowserClient(url, anonKey);
}
