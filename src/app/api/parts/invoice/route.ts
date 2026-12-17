import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { invoicePdf } from "@/lib/parts/invoice";
import { invoiceFileName, invoiceLabels, loadInvoiceData } from "@/lib/parts/mail";

/**
 * The invoice of a parts order as a PDF: ?ref=<order reference>&lang=da|en,
 * plus &t=<token> from the e-mail link. The database decides who may have it
 * (parts_track: the buyer, an admin, or the holder of the order's token).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const ref = (sp.get("ref") ?? "").trim().slice(0, 40);
  const token = sp.get("t");
  const locale = sp.get("lang") === "en" ? "en" : "da";
  const none = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!/^[A-Za-z0-9-]{3,40}$/.test(ref)) return none();
  const supabase = await createClient();
  const { data } = await supabase.rpc("parts_track", { p_ref: ref, p_token: token && /^[0-9a-f]{64}$/.test(token) ? token : null });
  const order = data as { id: string; invoice_no: number | null } | null;
  const db = createServiceClient();
  if (!order?.invoice_no || !db) return none();
  const loaded = await loadInvoiceData(db, order.id, locale);
  if (!loaded?.data.invoiceNo) return none();
  const pdf = await invoicePdf(loaded.data, await invoiceLabels(locale), locale);
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoiceFileName(loaded.data.invoiceNo)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
