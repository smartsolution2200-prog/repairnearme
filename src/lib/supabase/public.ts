import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";

/**
 * Supabase client for public, non-personal data (catalogue, public partner
 * search). Uses the anon key and no cookies, so it never acts as a user and
 * its results can be cached and shared between visitors. RLS still applies.
 */
export function createPublicClient() {
  const { url, anonKey } = getSupabaseEnv();
  return createSupabaseClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
