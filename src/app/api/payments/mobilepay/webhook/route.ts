import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { syncPayment } from "@/lib/payments/sync";
import { syncPartsPayment } from "@/lib/parts/server";

const REF = /^[a-zA-Z0-9-]{8,64}$/;

/**
 * MobilePay webhook. The body only tells us which payment changed; we never
 * trust its state. We read the payment back from MobilePay with our own keys
 * and store that, so a forged call can at most trigger a re-check.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { reference?: unknown } | null;
  const ref = typeof body?.reference === "string" ? body.reference : "";
  if (!REF.test(ref)) return NextResponse.json({ ok: false }, { status: 400 });
  after(async () => {
    await (ref.startsWith("rnmp-") ? syncPartsPayment(ref) : syncPayment(ref));
  });
  return NextResponse.json({ ok: true });
}
