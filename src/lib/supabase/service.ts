import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Supabase client with the service role key. It bypasses Row Level Security,
 * so it is used ONLY on the server, for work without a signed-in user: payment
 * states read back from MobilePay, parts shop jobs, and the kiosk app, whose
 * key this server checks. Returns null when the key is not configured (those
 * parts then stay off).
 */
export function createServiceClient() {
  const url = process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
