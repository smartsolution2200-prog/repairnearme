import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { localeFromPath, safeNextPath } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: EmailOtpType[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
];

/**
 * Landing point for links in Supabase emails (confirm sign-up, reset
 * password). Supports both link styles:
 *  - ?code=...                 (default Supabase email templates, PKCE flow;
 *                               must be opened in the same browser)
 *  - ?token_hash=...&type=...  (custom email templates; works on any device)
 * On success the session cookie is set and the user is sent to `next`.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(
    searchParams.get("next"),
    `/${routing.defaultLocale}/account`,
  );
  const locale = localeFromPath(next);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const supabase = await createClient();
  let ok = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    ok = !error;
  }

  const target = ok ? next : `/${locale}/login?error=link`;
  // Behind the tunnel the request's own origin is http://localhost:3000, so the
  // configured public address wins.
  const site = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, "");
  return NextResponse.redirect(new URL(target, site));
}
