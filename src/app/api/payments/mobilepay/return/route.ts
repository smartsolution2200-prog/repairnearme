import { NextResponse, type NextRequest } from "next/server";
import { syncPayment } from "@/lib/payments/sync";
import { syncPartsPayment } from "@/lib/parts/server";

const REF = /^[a-zA-Z0-9-]{8,64}$/;

/**
 * MobilePay sends the customer back here after paying (or giving up). We read
 * the payment from MobilePay, store its state and show the booking. The URL
 * itself proves nothing; only MobilePay's answer counts.
 */
export async function GET(request: NextRequest) {
  const ref = request.nextUrl.searchParams.get("ref") ?? "";
  const locale = request.nextUrl.searchParams.get("locale") === "en" ? "en" : "da";
  const site = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, "");
  if (!REF.test(ref)) return NextResponse.redirect(`${site}/${locale}/bookings`, 303);
  if (ref.startsWith("rnmp-")) {
    const p = await syncPartsPayment(ref);
    return NextResponse.redirect(p ? `${site}/${locale}/parts/order?id=${p.orderId}&pay=state_${p.state}` : `${site}/${locale}/parts/order`, 303);
  }
  const r = await syncPayment(ref);
  if (!r) return NextResponse.redirect(`${site}/${locale}/bookings`, 303);
  return NextResponse.redirect(`${site}/${locale}/booking?id=${r.jobId}&pay=state_${r.state}`, 303);
}
