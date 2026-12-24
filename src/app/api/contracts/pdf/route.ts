import { NextResponse, type NextRequest } from "next/server";
import { type Signature, contractFileName, signedPdf, unsignedPdf } from "@/lib/contracts/load";
import { kioskKeyHash } from "@/lib/kiosk/session";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A contract as a PDF: ?id=<signature> (for the party that signed, its kiosk
 * device, or an admin) or ?version=<version>&lang=da|en (admins only, such as
 * a draft for an adviser). The database decides who may have it.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const none = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const send = (pdf: Uint8Array, name: string) => new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
  const supabase = await createClient();
  const id = sp.get("id") ?? "";
  if (UUID.test(id)) {
    let s = (await supabase.rpc("contract_signature", { p_id: id })).data as Signature | null;
    const hash = s ? null : await kioskKeyHash();
    const db = hash ? createServiceClient() : null;
    if (db) s = (await db.rpc("kiosk_contract_signature", { p_key_hash: hash, p_id: id })).data as Signature | null;
    return s ? send(await signedPdf(s), contractFileName(s.kind, s.version)) : none();
  }
  const version = sp.get("version") ?? "";
  if (!UUID.test(version)) return none();
  const { data } = await supabase.rpc("admin_contracts");
  const v = (data as { versions: { id: string; kind: string; version: number; body_da: string; body_en: string }[] } | null)?.versions.find((x) => x.id === version);
  const locale = sp.get("lang") === "en" ? "en" : "da";
  return v ? send(await unsignedPdf(locale === "da" ? v.body_da : v.body_en, v.version, locale), contractFileName(`${v.kind}-${locale}`, v.version)) : none();
}
