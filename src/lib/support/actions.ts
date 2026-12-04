"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { CASE_STATUSES, CASE_TOPICS, type CaseStatus, type CaseTopic } from "./cases";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function caseId(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** A signed-in customer or shop member asks RepairNearMe for help, optionally about one booking. */
export async function openCase(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const topic = String(formData.get("topic") ?? "") as CaseTopic;
  const message = String(formData.get("message") ?? "").trim().slice(0, 2000);
  const rawJob = String(formData.get("jobId") ?? "");
  const jobId = UUID.test(rawJob) ? rawJob : null;
  const back = { pathname: "/support" as const, query: jobId ? { job: jobId } : {} };
  if (!CASE_TOPICS.includes(topic)) return redirect({ href: { ...back, query: { ...back.query, error: "topic" } }, locale });
  if (message.length < 10) return redirect({ href: { ...back, query: { ...back.query, error: "message" } }, locale });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_support_ticket", { p_topic: topic, p_message: message, p_job_id: jobId });
  if (error) {
    console.error("support case failed", error.code, error.hint);
    const code = error.hint === "too_many" ? "tooMany" : "1";
    return redirect({ href: { ...back, query: { ...back.query, error: code } }, locale });
  }
  revalidatePath(`/${locale}/support`);
  revalidatePath(`/${locale}/admin/support`);
  return redirect({ href: { pathname: "/support", query: { id: String(data), done: "opened" } }, locale });
}

/** The person who opened the case, or an admin, writes on it. */
export async function replyCase(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = caseId(formData.get("caseId"));
  if (!id) return redirect({ href: "/support", locale });
  const body = String(formData.get("body") ?? "").trim().slice(0, 2000);
  const back = { pathname: "/support" as const, query: { id: String(id) } };
  if (!body) return redirect({ href: { ...back, query: { ...back.query, error: "empty" } }, locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("post_support_message", { p_ticket_id: id, p_body: body });
  if (error) console.error("support reply failed", error.code, error.hint);
  revalidatePath(`/${locale}/support`);
  revalidatePath(`/${locale}/admin/support`);
  return redirect({ href: { ...back, query: { ...back.query, ...(error ? { error: "1" } : { done: "reply" }) } }, locale });
}

/** Admins move a case between open, in progress and resolved. */
export async function setCaseStatus(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = caseId(formData.get("caseId"));
  const status = String(formData.get("status") ?? "") as CaseStatus;
  if (!id || !CASE_STATUSES.includes(status)) return redirect({ href: "/admin/support", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_support_ticket_status", { p_ticket_id: id, p_status: status });
  if (error) console.error("support status failed", error.code, error.hint);
  revalidatePath(`/${locale}/support`);
  revalidatePath(`/${locale}/admin/support`);
  return redirect({ href: { pathname: "/support", query: { id: String(id), ...(error ? { error: "1" } : { done: "status" }) } }, locale });
}
