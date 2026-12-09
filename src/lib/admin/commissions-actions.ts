"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { commissionProblem, readCommission } from "./commissions";
import { parseMonth } from "@/lib/commission-statement";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function back(locale: ReturnType<typeof toLocale>, query: Record<string, string>) {
  revalidatePath(`/${locale}/admin/commissions`);
  return redirect({ href: { pathname: "/admin/commissions", query }, locale });
}

async function isAdmin() {
  const access = await getUserAccess();
  return Boolean(access?.access.platformRoles.includes("admin"));
}

/** Adds or changes a commission rule. The database checks for admin again and writes the audit log. */
export async function saveCommissionRule(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const id = String(formData.get("id") ?? "");
  if (id && !UUID.test(id)) return back(locale, { error: "generic" });
  const c = readCommission((k) => formData.get(k));
  const problem = commissionProblem(c);
  if (problem) return back(locale, { error: problem });
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_commission_rule", {
    p_rule_id: id || null, p_partner_id: c.partnerId, p_category_id: c.categoryId, p_kind: c.kind,
    p_percent_bp: c.kind === "percent" ? c.value : null, p_fixed_ore: c.kind === "fixed" ? c.value : null,
    p_starts_on: c.startsOn, p_ends_on: c.endsOn, p_note: c.note || null,
  });
  if (error) {
    if (error.code === "23505") return back(locale, { error: "scopeTaken" });
    if (error.code === "22023" && (error.hint === "value" || error.hint === "dates" || error.hint === "note")) return back(locale, { error: error.hint });
    console.error("commission save failed", error.code);
    return back(locale, { error: "generic" });
  }
  return back(locale, { done: id ? "saved" : "added" });
}

/** Switches a rule off (kept for history) or on again. */
export async function setCommissionRuleActive(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return back(locale, { error: "generic" });
  const active = formData.get("active") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_commission_rule_active", { p_rule_id: id, p_active: active });
  if (error) {
    console.error("commission active failed", error.code);
    return back(locale, { error: error.code === "23505" ? "scopeTaken" : "generic" });
  }
  return back(locale, { done: active ? "on" : "off" });
}

/** Marks one shop's month as invoiced or paid, or undoes it. Recorded by hand: no money moves here. */
export async function markCommissionMonth(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const partnerId = String(formData.get("partnerId") ?? "");
  const month = parseMonth(formData.get("month"));
  const step = String(formData.get("step") ?? "");
  const done = formData.get("done") === "1";
  const back2 = (query: Record<string, string>) => {
    revalidatePath(`/${locale}/admin/commissions/statements`);
    return redirect({ href: { pathname: "/admin/commissions/statements", query: { m: month ?? "", ...query } }, locale });
  };
  if (!UUID.test(partnerId) || !month || (step !== "invoiced" && step !== "paid")) return back2({ error: "generic" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_commission_month", {
    p_partner_id: partnerId, p_month: `${month}-01`, p_step: step, p_done: done,
  });
  if (error) {
    console.error("commission month mark failed", error.code);
    return back2({ error: "generic" });
  }
  return back2({ done: done ? step : "undone" });
}
