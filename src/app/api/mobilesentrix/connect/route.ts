import { NextResponse, type NextRequest } from "next/server";
import { getUserAccess } from "@/lib/auth/access";
import { sealRequestToken, startSignIn, supplierKeys } from "@/lib/parts/supplier";

/**
 * Admin: start the MobileSentrix sign-in (OAuth 1.0a). We get a request token,
 * keep it sealed in a short httpOnly cookie, and send the admin to
 * MobileSentrix; they come back to /api/mobilesentrix/callback.
 */
export async function GET(request: NextRequest) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, "");
  const locale = request.nextUrl.searchParams.get("locale") === "en" ? "en" : "da";
  const me = await getUserAccess();
  if (!me?.access.platformRoles.includes("admin")) return new NextResponse("Not found", { status: 404 });
  if (!(await supplierKeys())) return NextResponse.redirect(`${site}/${locale}/admin/parts?connect=missing`, 303);
  try {
    const { url, token } = await startSignIn(`${site}/api/mobilesentrix/callback`);
    const res = NextResponse.redirect(url, 303);
    res.cookies.set("rnm_ms_oauth", sealRequestToken({ ...token, locale }), { httpOnly: true, secure: site.startsWith("https://"), sameSite: "lax", maxAge: 900, path: "/api/mobilesentrix" });
    return res;
  } catch (e) {
    console.error("mobilesentrix initiate", e instanceof Error ? e.message : "error");
    return NextResponse.redirect(`${site}/${locale}/admin/parts?connect=failed`, 303);
  }
}
