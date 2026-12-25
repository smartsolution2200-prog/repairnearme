import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { oneAddress } from "./lib/one-address";
import { siteBaseUrl } from "./lib/site";
import { refreshSession } from "./lib/supabase/proxy";

const intlMiddleware = createMiddleware(routing);

// Next.js 16 renamed the `middleware` file convention to `proxy`.
export default async function proxy(request: NextRequest) {
  // 0. One secure address, so logins are always encrypted and Google sees no copies.
  const { pathname, search } = request.nextUrl;
  const target = oneAddress(siteBaseUrl(), request.headers.get("host"), request.headers.get("cf-visitor"), pathname + search);
  if (target) return NextResponse.redirect(target, 308);

  // 1. Refresh the Supabase session first, so the request that next-intl
  //    forwards to the page already carries the fresh auth cookies.
  const cookiesToSet = await refreshSession(request);

  // 2. Locale routing (redirects / rewrites).
  const response = intlMiddleware(request);

  // 3. Send the refreshed auth cookies back to the browser.
  cookiesToSet.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );
  return response;
}

export const config = {
  // Run on all paths except API routes, Next.js internals and static files.
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
