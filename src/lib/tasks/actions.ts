"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { getBrands, getMainCategories } from "@/lib/catalogue";
import { parsePriceKr } from "@/lib/partners/services";
import { notifyJob } from "@/lib/notify/sms";
import { geocode } from "@/lib/search/geocode";
import { notifyMatches, notifyNewTask, notifyOffer } from "./notify";
import { type MediaProblem, TASK_MEDIA_TYPES, type TaskErrors, type TaskMediaType, looksLikeTaskMedia, mediaProblem, readOfferAmount, readTask, validateTask } from "./tasks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Loc = ReturnType<typeof toLocale>;

function refresh(locale: Loc) {
  for (const p of ["/tasks", "/partner/tasks", "/admin/tasks"]) revalidatePath(`/${locale}${p}`);
}
function offerId(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export type PostTaskState = { errors?: TaskErrors; error?: MediaProblem | "tooMany" | "generic" };

/**
 * The customer posts a repair request with pictures and short videos. It waits
 * for an admin before professionals see it. Errors come back to the form, which
 * keeps what was typed.
 */
export async function postTask(_prev: PostTaskState, formData: FormData): Promise<PostTaskState> {
  const locale = toLocale(formData.get("locale"));
  const [mains, brands] = await Promise.all([getMainCategories(locale), getBrands(locale)]);
  if (!mains) return { error: "generic" };
  const slug = String(formData.get("category") ?? "");
  const main = mains.find((m) => m.subs.some((c) => c.slug === slug));
  if (!main) return { errors: { category: "required" } };
  const values = readTask(formData, main.formKind);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen" }).format(new Date());
  const { errors, budgetOre, budgetMaxOre } = validateTask(
    values, main.formKind, parsePriceKr(values.budget), parsePriceKr(values.budgetMax),
    main.subs.map((c) => c.slug), (brands ?? []).map((b) => b.slug), today);
  if (Object.keys(errors).length) return { errors };

  // Check the files before anything is stored.
  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  const problem = mediaProblem(files);
  if (problem) return { error: problem };
  const media: { bytes: Uint8Array; type: TaskMediaType }[] = [];
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!looksLikeTaskMedia(bytes, f.type)) return { error: "fileType" };
    media.push({ bytes, type: f.type as TaskMediaType });
  }

  // The postcode's area is the position used to find professionals nearby.
  // If the lookup fails the request is still saved and is matched by trade only.
  const place = await geocode(`${values.postcode} ${values.city}`);
  const supabase = await createClient();
  const { data: taskId, error } = await supabase.rpc("create_repair_task", {
    p_category_slug: values.category, p_brand_slug: values.brand || null, p_device_model: values.title.slice(0, 100),
    p_description: values.description, p_budget_ore: budgetOre, p_postcode: values.postcode,
    p_details: values.details, p_budget_type: values.budgetType, p_budget_max_ore: budgetMaxOre, p_city: values.city,
    p_urgency: values.urgency, p_preferred_date: values.preferredDate || null, p_service_types: values.serviceTypes,
    p_lat: place.status === "ok" ? place.lat : null, p_lng: place.status === "ok" ? place.lng : null,
  });
  if (error || typeof taskId !== "string") {
    console.error("task create failed", error?.code, error?.hint);
    if (error?.code === "42501") return redirect({ href: { pathname: "/login", query: { next: `/${locale}/tasks` } }, locale });
    return { error: error?.hint === "too_many" ? "tooMany" : "generic" };
  }

  const paths: string[] = [];
  for (const [i, p] of media.entries()) {
    const path = `tasks/${taskId}/p${i + 1}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${TASK_MEDIA_TYPES[p.type]}`;
    const up = await supabase.storage.from("task-photos").upload(path, p.bytes, { contentType: p.type });
    if (up.error) console.error("task file upload failed", up.error.message);
    else paths.push(path);
  }
  let photoProblem = paths.length < media.length;
  if (paths.length) {
    const set = await supabase.rpc("set_repair_task_photos", { p_task_id: taskId, p_paths: paths });
    if (set.error) {
      console.error("task photos record failed", set.error.code);
      photoProblem = true;
    }
  }
  notifyNewTask(taskId);
  refresh(locale);
  return redirect({ href: { pathname: "/tasks", query: photoProblem ? { done: "posted", photos: "failed" } : { done: "posted" } }, locale });
}

/** The customer withdraws a task that has no booking yet. */
export async function cancelTask(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const taskId = String(formData.get("taskId") ?? "");
  if (!UUID.test(taskId)) return redirect({ href: "/tasks", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_repair_task", { p_task_id: taskId });
  if (error) console.error("task cancel failed", error.code);
  refresh(locale);
  return redirect({ href: { pathname: "/tasks", query: error ? { error: "generic" } : { done: "cancelled" } }, locale });
}

/** The customer picks an offer: it becomes a booking at that price, paid from the booking page. */
export async function acceptOffer(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = offerId(formData.get("offerId"));
  if (!id) return redirect({ href: "/tasks", locale });
  const name = String(formData.get("contactName") ?? "").trim().slice(0, 200);
  const phone = String(formData.get("contactPhone") ?? "").trim().slice(0, 32);
  if (!name || phone.replace(/\D/g, "").length < 6) {
    return redirect({ href: { pathname: "/tasks", query: { error: "contact", offer: String(id) } }, locale });
  }
  // Home visits and collections: the address. The database asks for it when the offer needs it.
  const address = (k: string, max: number) => String(formData.get(k) ?? "").trim().slice(0, max) || null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_task_offer", {
    p_offer_id: id, p_contact_name: name, p_contact_phone: phone,
    p_street: address("street", 200), p_postcode: address("postcode", 4), p_city: address("city", 100),
  });
  const row = (data as { job_id: string; reference: string }[] | null)?.[0];
  if (error || !row) {
    console.error("offer accept failed", error?.code, error?.hint);
    return redirect({ href: { pathname: "/tasks", query: { error: error?.hint === "offer" ? "offerGone" : error?.hint === "address" ? "address" : "generic" } }, locale });
  }
  // The shop gets the usual "new booking" text and email.
  await notifyJob(supabase, row.job_id, "new_job");
  refresh(locale);
  revalidatePath(`/${locale}/bookings`);
  return redirect({ href: { pathname: "/booking", query: { id: row.job_id, from: "task" } }, locale });
}

/** Admins approve a waiting task, or reject / close it with a short note. */
export async function reviewTask(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const taskId = String(formData.get("taskId") ?? "");
  const show = String(formData.get("show") ?? "");
  if (!UUID.test(taskId)) return redirect({ href: "/admin/tasks", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_repair_task", {
    p_task_id: taskId, p_approve: formData.get("decision") === "approve",
    p_note: String(formData.get("note") ?? "").trim().slice(0, 500) || null,
  });
  if (error) console.error("task review failed", error.code);
  else if (formData.get("decision") === "approve") notifyMatches(taskId);
  refresh(locale);
  return redirect({ href: { pathname: "/admin/tasks", query: { ...(show ? { show } : {}), ...(error ? { error: "1" } : { done: "1" }) } }, locale });
}

/** A shop owner or manager accepts the customer's budget or sends their own price. */
export async function sendOffer(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const partnerId = String(formData.get("partnerId") ?? "");
  const taskId = String(formData.get("taskId") ?? "");
  if (!UUID.test(partnerId) || !UUID.test(taskId)) return redirect({ href: "/partner", locale });
  const back = (query: Record<string, string>) =>
    redirect({ href: { pathname: "/partner/tasks", query: { id: partnerId, ...query } }, locale });
  const supabase = await createClient();
  const { data: task } = await supabase.from("repair_tasks").select("budget_ore").eq("id", taskId).maybeSingle();
  if (!task) return back({ error: "taskGone" });
  const amount = readOfferAmount(String(formData.get("choice") ?? ""), parsePriceKr(formData.get("price")), task.budget_ore as number | null);
  if (amount === null) return back({ error: "price", task: taskId });
  const { data: sentId, error } = await supabase.rpc("send_task_offer", {
    p_task_id: taskId, p_partner_id: partnerId, p_amount_ore: amount,
    p_note: String(formData.get("note") ?? "").trim().slice(0, 1000) || null,
    p_service_type: String(formData.get("serviceType") ?? "") || null,
  });
  if (error) console.error("task offer failed", error.code, error.hint);
  else if (typeof sentId === "number") notifyOffer(sentId);
  refresh(locale);
  return back(error ? { error: error.hint === "task" ? "taskGone" : error.hint === "authorisation" ? "authorisation" : "generic" } : { done: "sent" });
}

/** A shop owner or manager takes back an offer the customer has not picked yet. */
export async function withdrawOffer(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const partnerId = String(formData.get("partnerId") ?? "");
  const id = offerId(formData.get("offerId"));
  if (!UUID.test(partnerId) || !id) return redirect({ href: "/partner", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_task_offer", { p_offer_id: id });
  if (error) console.error("task offer withdraw failed", error.code);
  refresh(locale);
  return redirect({ href: { pathname: "/partner/tasks", query: { id: partnerId, ...(error ? { error: "generic" } : { done: "withdrawn" }) } }, locale });
}
