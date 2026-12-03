import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import { getSupabaseEnv } from "./env";

type CookieToSet = {
  name: string;
  value: string;
  options?: CookieOptions;
};

/**
 * Refreshes the Supabase session on every page request.
 *
 * Fresh auth cookies are written onto the incoming request (so Server
 * Components in this request see the new session) and returned so the
 * proxy can copy them onto the outgoing response (so the browser keeps them).
 * This only refreshes tokens; it never decides who may see what. Each page
 * and Server Action checks the user itself.
 */
export async function refreshSession(
  request: NextRequest,
): Promise<CookieToSet[]> {
  // Without Supabase settings (e.g. a fresh local checkout) the public pages
  // still work; there is simply no session to refresh.
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return [];
  }
  const { url, anonKey } = getSupabaseEnv();
  const cookiesToSet: CookieToSet[] = [];

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookies) {
        cookies.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          cookiesToSet.push({ name, value, options });
        });
      },
    },
  });

  // Do not put code between createServerClient and getClaims: this call is
  // what refreshes an expired access token.
  await supabase.auth.getClaims();

  return cookiesToSet;
}
