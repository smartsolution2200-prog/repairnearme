import { NextResponse, type NextRequest } from "next/server";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { currentMonth, monthRange, oreToCsv, parseMonth, toCsv } from "@/lib/commission-statement";

const PAGE = 1000;

type Row = {
  completed_on: string; base_ore: number | null; commission_ore: number | null; percent_bp: number | null;
  fixed_ore: number | null; kind: "percent" | "fixed" | null; invoiced_at: string | null; paid_at: string | null;
  partners: { display_name: string; cvr: string | null } | null;
  repair_jobs: { reference: string } | null;
};

/** One month's commission lines for invoicing shops, as CSV. Admins only. */
export async function GET(request: NextRequest) {
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) {
    return new NextResponse("Not found", { status: 404 });
  }
  const month = parseMonth(request.nextUrl.searchParams.get("m")) ?? currentMonth();
  const { from, to } = monthRange(month);
  const supabase = await createClient();
  const rows: Row[] = [];
  for (let a = 0; ; a += PAGE) {
    const { data, error } = await supabase.from("commission_entries")
      .select("completed_on, base_ore, commission_ore, percent_bp, fixed_ore, kind, invoiced_at, paid_at, partners(display_name, cvr), repair_jobs(reference)")
      .gte("completed_on", from).lt("completed_on", to)
      .order("partner_id").order("completed_on").order("id").range(a, a + PAGE - 1);
    if (error) {
      console.error("commission export failed", error.code);
      return new NextResponse("Export failed", { status: 500 });
    }
    rows.push(...(data as unknown as Row[]));
    if (data.length < PAGE) break;
  }
  const rate = (r: Row) =>
    r.kind === "percent" ? `${String((r.percent_bp ?? 0) / 100).replace(".", ",")} %`
      : r.kind === "fixed" ? `${oreToCsv(r.fixed_ore)} kr.` : "";
  const csv = toCsv([
    ["Shop", "CVR", "Completed", "Job", "Repair price (DKK)", "Rate", "Commission (DKK)", "Invoiced", "Paid"],
    ...rows.map((r) => [
      r.partners?.display_name ?? "", r.partners?.cvr ?? "", r.completed_on, r.repair_jobs?.reference ?? "",
      oreToCsv(r.base_ore), rate(r), oreToCsv(r.commission_ore),
      r.invoiced_at?.slice(0, 10) ?? "", r.paid_at?.slice(0, 10) ?? "",
    ]),
  ]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="repairnearme-commission-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
