import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getUserAccess } from "@/lib/auth/access";
import { authorizeUrl } from "@/lib/parts/core";
import { supplierBase, supplierKeys } from "@/lib/parts/supplier";

/** Admin: send the admin to MobileSentrix to sign in; they come back to /api/mobilesentrix/callback. */
export async function GET(request: NextRequest) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, "");
  const locale = request.nextUrl.searchParams.get("locale") === "en" ? "en" : "da";
  const me = await getUserAccess();
  if (!me?.access.platformRoles.includes("admin")) return new NextResponse("Not found", { status: 404 });
  const keys = await supplierKeys();
  const { base, consumerName } = await supplierBase();
  if (!keys || !consumerName) return NextResponse.redirect(`${site}/${locale}/admin/parts?connect=missing`, 303);
  const res = NextResponse.redirect(authorizeUrl(base, consumerName, keys.consumerKey, `${site}/api/mobilesentrix/callback`), 303);
  // Proves on the way back that this admin started the sign-in.
  res.cookies.set("rnm_ms_oauth", `${locale}.${randomBytes(16).toString("hex")}`, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 900, path: "/api/mobilesentrix" });
  return res;
}
