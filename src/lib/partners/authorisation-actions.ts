"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { AUTHORISATIONS } from "./authorisations";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An owner or manager enters authorisation numbers; an admin checks each one. The database checks the role. */
export async function saveAuthorisations(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const partnerId = String(formData.get("partnerId") ?? "");
  if (!UUID.test(partnerId)) return redirect({ href: "/partner", locale });
  const supabase = await createClient();
  let failed = false;
  for (const kind of AUTHORISATIONS) {
    const number = String(formData.get(`auth-${kind}`) ?? "").trim().slice(0, 60);
    if (!number) continue;
    const { error } = await supabase.rpc("submit_partner_authorisation", { p_partner_id: partnerId, p_kind: kind, p_number: number });
    if (error) {
      console.error("authorisation save failed", error.code);
      failed = true;
    }
  }
  revalidatePath(`/${locale}/partner/services`);
  return redirect({ href: { pathname: "/partner/services", query: { id: partnerId, auth: failed ? "error" : "saved" } }, locale });
}

/** Admins approve or refuse a number after checking it in the public register. The database checks the role. */
export async function reviewAuthorisation(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const partnerId = String(formData.get("partnerId") ?? "");
  const kind = String(formData.get("kind") ?? "");
  const status = String(formData.get("back") ?? "approved");
  const back = (query: Record<string, string>) => redirect({ href: { pathname: "/admin/partners", query: { status, ...query } }, locale });
  if (!UUID.test(partnerId)) return back({ error: "1" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_partner_authorisation", {
    p_partner_id: partnerId, p_kind: kind, p_approve: formData.get("decision") === "approve",
  });
  if (error) console.error("authorisation review failed", error.code);
  revalidatePath(`/${locale}/admin/partners`);
  return back(error ? { error: "1" } : { done: "authorisation" });
}
