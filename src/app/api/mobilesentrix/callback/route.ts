import { NextResponse, type NextRequest } from "next/server";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { exchangeTokens, openRequestToken, sealSupplierKeys, supplierKeys } from "@/lib/parts/supplier";

const TOKEN = /^[A-Za-z0-9._~-]{4,200}$/; // the verifier

/**
 * MobileSentrix sends the admin back here after signing in, with
 * oauth_token and oauth_verifier. With the request token from our cookie we
 * trade them for an access token, seal it
 * with the other keys and store it. Only an admin who started the sign-in
 * from Admin > Parts shop (cookie) can finish it.
 */
export async function GET(request: NextRequest) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, "");
  const started = openRequestToken(request.cookies.get("rnm_ms_oauth")?.value ?? "");
  const locale = started?.locale ?? "da";
  const done = (r: string) => {
    const res = NextResponse.redirect(`${site}/${locale}/admin/parts?connect=${r}`, 303);
    res.cookies.delete({ name: "rnm_ms_oauth", path: "/api/mobilesentrix" });
    return res;
  };
  const me = await getUserAccess();
  if (!me?.access.platformRoles.includes("admin")) return new NextResponse("Not found", { status: 404 });
  const token = request.nextUrl.searchParams.get("oauth_token") ?? "";
  const verifier = request.nextUrl.searchParams.get("oauth_verifier") ?? "";
  if (!started || token !== started.key || !TOKEN.test(verifier)) return done("failed");
  const keys = await supplierKeys();
  if (!keys) return done("missing");
  try {
    const t = await exchangeTokens(started, verifier);
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_save_parts_credentials", {
      p_ciphertext: sealSupplierKeys({ ...keys, ...t }), p_key_hint: keys.consumerKey.slice(-4), p_connected: true,
    });
    return done(error ? "failed" : "ok");
  } catch (e) {
    console.error("mobilesentrix connect", e instanceof Error ? e.message : "error");
    return done("failed");
  }
}
