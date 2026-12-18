"use server";

import { revalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { loadShopKiosks } from "@/lib/kiosk/load";
import { getModelOffers, getModels, getOffers, getPartnerProfile } from "@/lib/catalogue";
import { parsePriceKr } from "@/lib/partners/services";
import { notifyJob } from "@/lib/notify/sms";
import { isSmsEvent } from "@/lib/notify/sms-text";
import { beginJobPayment, captureJobIfDue, releaseIfPriceChanged, releaseJobReservation } from "@/lib/payments/flow";
import { CAPTURE_STATUSES } from "@/lib/payments/mobilepay-core";
import {
  type BookingErrors,
  type BookingValues,
  type JobStatus,
  type ServiceType,
  JOB_STATUSES,
  copenhagenToDate,
  readBooking,
  validateBooking,
} from "./status";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type BookingState = {
  status: "idle" | "error";
  /** A key into Booking.errors. */
  error?: "fixFields" | "notAvailable" | "signIn" | "generic" | "paused" | "badCode" | "kioskGone";
  fieldErrors?: BookingErrors;
  values?: BookingValues;
  /** The company the booking is for, kept when the form comes back with errors. */
  businessId?: string;
  businessDeviceId?: string;
  discountCode?: string;
  payment?: string;
};

type BookInput = { partnerId: string; values: BookingValues; businessId: string; businessDeviceId: string; kioskId: string };
type BookResult =
  | { ok: true; jobId: string; companyFailed: boolean; kioskFailed: boolean }
  | { ok: false; state: BookingState };

/** True when an admin has paused new bookings in Settings. */
async function bookingsPaused(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("site_settings").select("value").eq("key", "bookings_paused").maybeSingle();
  return data?.value === "true";
}

/** Checks one booking against the shop's offer; with `create`, also stores it. */
async function bookOne({ partnerId, values, businessId, businessDeviceId, kioskId }: BookInput, create: boolean): Promise<BookResult> {
  const fail = (state: BookingState): BookResult => ({ ok: false, state });
  if (!UUID.test(partnerId)) return fail({ status: "error", error: "notAvailable", values });
  if (await bookingsPaused()) return fail({ status: "error", error: "paused", values });

  const [profile, offers] = await Promise.all([getPartnerProfile(partnerId), getOffers([partnerId])]);
  if (profile === "missing") return fail({ status: "error", error: "notAvailable", values });
  if (!profile || !offers) return fail({ status: "error", error: "generic", values });
  const offer = offers.get(partnerId);
  const serviceTypes: ServiceType[] = [
    ...(profile.offersDropoff ? (["dropoff"] as const) : []),
    ...(profile.offersPickup ? (["pickup"] as const) : []),
    ...(profile.offersHomeVisit ? (["home_visit"] as const) : []),
  ];
  const fieldErrors = validateBooking(
    values,
    { categories: offer?.categories ?? [], brands: offer?.brands ?? [], serviceTypes },
    new Date(),
    copenhagenToDate,
  );
  // A model picked from the shop's price list must have a price for the repair.
  const model = values.modelSlug ? (await getModels())?.find((m) => m.slug === values.modelSlug) : undefined;
  if (values.modelSlug) {
    const prices = model ? (await getModelOffers([partnerId], model.id))?.get(partnerId) : undefined;
    if (!prices?.some((p) => p.category === values.category && p.variant === values.variant)) {
      fieldErrors.deviceModel = "noModelPrice";
    }
  }
  if (Object.keys(fieldErrors).length) return fail({ status: "error", error: "fixFields", fieldErrors, values, businessId, businessDeviceId });
  if (kioskId && !(await loadShopKiosks(partnerId)).some((k) => k.id === kioskId)) {
    return fail({ status: "error", error: "kioskGone", values, businessId, businessDeviceId });
  }
  if (!create) return { ok: true, jobId: "", companyFailed: false, kioskFailed: false };

  const needsAddress = values.serviceType !== "dropoff";
  const common = {
    p_partner_id: partnerId,
    p_category_slug: values.category,
    p_problem: values.problem,
    p_service_type: values.serviceType,
    p_preferred_time: values.preferredTime ? copenhagenToDate(values.preferredTime)!.toISOString() : null,
    p_contact_name: values.contactName,
    p_contact_phone: values.contactPhone,
    p_street: needsAddress ? values.street : null,
    p_postcode: needsAddress ? values.postcode : null,
    p_city: needsAddress ? values.city : null,
  };
  const supabase = await createClient();
  const { data, error } = model
    ? await supabase.rpc("create_model_repair_request", { ...common, p_model_slug: model.slug, p_variant: values.variant })
    : await supabase.rpc("create_repair_request", {
        ...common,
        p_brand_slug: values.brand || null,
        p_device_model: values.deviceModel || null,
      });
  const row = Array.isArray(data) ? (data[0] as { job_id?: string } | undefined) : undefined;
  if (error || !row?.job_id) {
    console.error("create booking failed", error?.code, error?.hint);
    if (error?.code === "P0002" || error?.code === "22023") return fail({ status: "error", error: "notAvailable", values });
    return fail({ status: "error", error: "generic", values, businessId, businessDeviceId });
  }
  // A booking for the customer's company. The database checks they are an active member.
  let companyFailed = false;
  if (businessId) {
    const linked = await supabase.rpc("link_job_to_business", { p_job_id: row.job_id, p_business_id: businessId, p_device_id: businessDeviceId || null });
    if (linked.error) {
      console.error("company booking link failed", linked.error.code);
      companyFailed = true;
    }
  }
  let kioskFailed = false;
  if (kioskId) {
    const chosen = await supabase.rpc("choose_job_kiosk", { p_job_id: row.job_id, p_point_id: kioskId });
    if (chosen.error) {
      console.error("kiosk choice failed", chosen.error.code);
      kioskFailed = true;
    }
  }
  await notifyJob(supabase, row.job_id, "new_job");
  return { ok: true, jobId: row.job_id, companyFailed, kioskFailed };
}

/** Pay now only when the visit is soon: a MobilePay reservation can lapse after about 7 days. */
const PAY_NOW_MAX_DAYS = 6;

/**
 * Checkout: a signed-in customer books a repair with an approved shop. With
 * payment=mobilepay (and a fixed price) the customer goes straight on to
 * MobilePay, which reserves the money; the shop confirms afterwards. A
 * discount code is checked first, so a wrong code books nothing.
 */
export async function createBooking(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const locale = toLocale(formData.get("locale"));
  const values = readBooking((k) => formData.get(k));
  const rawBusiness = String(formData.get("businessId") ?? "");
  const businessId = UUID.test(rawBusiness) ? rawBusiness : "";
  const rawDevice = String(formData.get("businessDeviceId") ?? "");
  const code = String(formData.get("discountCode") ?? "").trim().toUpperCase().slice(0, 30);
  const rawKiosk = String(formData.get("kioskId") ?? "");
  const payment = formData.get("payment");
  const payNow = payment === "mobilepay" || payment === "card";
  const input: BookInput = {
    partnerId: String(formData.get("partnerId") ?? ""),
    values,
    businessId,
    businessDeviceId: businessId && UUID.test(rawDevice) ? rawDevice : "",
    kioskId: values.serviceType === "dropoff" && UUID.test(rawKiosk) ? rawKiosk : "",
  };
  const keep = { values, businessId, businessDeviceId: input.businessDeviceId, discountCode: code, payment: payNow ? String(payment) : "later" };
  if (!(await getUserAccess())) return { status: "error", error: "signIn", ...keep };
  const supabase = await createClient();
  let orderId: string | null = null;
  if (code) {
    // Check the booking before the code is used up.
    const check = await bookOne(input, false);
    if (!check.ok) return { ...check.state, ...keep };
    const { data, error } = await supabase.rpc("create_repair_order", { p_discount_code: code });
    const order = Array.isArray(data) ? (data[0] as { order_id?: string } | undefined) : undefined;
    if (error || !order?.order_id) {
      if (error?.code !== "22023") console.error("create order failed", error?.code);
      return { status: "error", error: error?.code === "22023" ? "badCode" : "generic", ...keep };
    }
    orderId = order.order_id;
  }
  const result = await bookOne(input, true);
  if (!result.ok) return { ...result.state, ...keep };
  if (orderId) {
    const attached = await supabase.rpc("attach_job_to_order", { p_job_id: result.jobId, p_order_id: orderId });
    if (attached.error) console.error("attach job to order failed", attached.error.code);
  }
  revalidatePath(`/${locale}/bookings`);
  const query: Record<string, string> = { id: result.jobId, booked: "1", ...(result.companyFailed ? { company: "failed" } : {}), ...(result.kioskFailed ? { kiosk: "failed" } : {}) };
  if (payNow) {
    const when = values.preferredTime ? copenhagenToDate(values.preferredTime) : null;
    if (when && when.getTime() - Date.now() > PAY_NOW_MAX_DAYS * 86_400_000) {
      query.pay = "pay_later";
    } else {
      const pay = await beginJobPayment(result.jobId, locale, payment === "card" ? "card" : "wallet");
      if ("url" in pay) nextRedirect(pay.url);
      query.pay = pay.reason;
    }
  }
  return redirect({ href: { pathname: "/booking", query }, locale });
}

/**
 * Moves a job to a new status: a shop member takes the next step, the
 * customer cancels, or an admin cancels. The database decides who may do
 * what; `back` says which page to return to.
 */
export async function changeJobStatus(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const status = String(formData.get("status") ?? "") as JobStatus;
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  const back = String(formData.get("back") ?? "");
  const partnerId = String(formData.get("partnerId") ?? "");
  const target =
    back === "board" && UUID.test(partnerId)
      ? { pathname: "/partner/board" as const, query: { id: partnerId } }
      : back === "partner" && UUID.test(partnerId)
      ? { pathname: "/partner/jobs" as const, query: { id: partnerId } }
      : back === "admin"
        ? { pathname: "/admin/jobs" as const, query: {} as Record<string, string> }
        : { pathname: "/booking" as const, query: { id: jobId } };
  if (!UUID.test(jobId) || !JOB_STATUSES.includes(status)) {
    return redirect({ href: { ...target, query: { ...target.query, error: "1" } }, locale });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_repair_job_status", { p_job_id: jobId, p_status: status, p_note: note });
  let pay: string | undefined;
  if (error) console.error("job status change failed", error.code, error.hint);
  else {
    if (isSmsEvent(status)) await notifyJob(supabase, jobId, status);
    // The database has allowed the step; now settle the MobilePay reservation to match it.
    if (status === "rejected" || status === "cancelled") {
      if (!(await releaseJobReservation(jobId))) pay = "cancel_failed";
    } else if ((CAPTURE_STATUSES as readonly string[]).includes(status)) {
      const r = await captureJobIfDue(jobId);
      if (r === "captured") pay = "state_captured";
      else if (r === "released") pay = "price_changed";
      else if (r === "failed") pay = "capture_failed";
    }
  }
  revalidatePath(`/${locale}/booking`);
  revalidatePath(`/${locale}/bookings`);
  revalidatePath(`/${locale}/partner/jobs`);
  revalidatePath(`/${locale}/admin/jobs`);
  return redirect({
    href: { ...target, query: { ...target.query, ...(error ? { error: "1" } : { done: status, ...(pay ? { pay } : {}) }) } },
    locale,
  });
}

/** An admin moves a requested or rejected job to another approved shop. */
export async function reassignJob(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  const jobId = String(formData.get("jobId") ?? "");
  const partnerId = String(formData.get("newPartnerId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  if (!UUID.test(jobId) || !UUID.test(partnerId)) {
    return redirect({ href: { pathname: "/admin/jobs", query: { error: "1" } }, locale });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("reassign_repair_job", { p_job_id: jobId, p_partner_id: partnerId, p_note: note });
  if (error) console.error("job reassign failed", error.code, error.hint);
  // The money was reserved with the first shop's MobilePay: release it; the customer pays the new shop.
  else await releaseJobReservation(jobId);
  revalidatePath(`/${locale}/admin/jobs`);
  return redirect({ href: { pathname: "/admin/jobs", query: error ? { error: "1" } : { done: "reassigned" } }, locale });
}

/** A technician takes a free job, or an owner or manager gives it to someone (empty: nobody). The database checks the technician's level. */
export async function assignTechnician(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const partnerId = String(formData.get("partnerId") ?? "");
  const technician = String(formData.get("technicianId") ?? "");
  const back = (query: Record<string, string>) => {
    revalidatePath(`/${locale}/partner/jobs`);
    return redirect({ href: { pathname: "/partner/jobs", query: { id: UUID.test(partnerId) ? partnerId : "", ...query } }, locale });
  };
  if (!UUID.test(jobId) || (technician && !UUID.test(technician))) return back({ error: "1" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_job_technician", { p_job_id: jobId, p_user: technician || null });
  if (error) console.error("job technician failed", error.code, error.hint);
  return back(error ? { error: ["type", "max", "taken"].includes(error.hint ?? "") ? error.hint! : "1" } : { done: "technician" });
}

/** A shop member sends the customer a price after looking at the device. */
export async function sendQuote(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const partnerId = String(formData.get("partnerId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  const back = { pathname: "/partner/jobs" as const, query: { id: UUID.test(partnerId) ? partnerId : "" } };
  const price = parsePriceKr(formData.get("price"));
  if (!UUID.test(jobId) || !price.ok || price.ore == null) {
    return redirect({ href: { ...back, query: { ...back.query, error: "price", job: jobId } }, locale });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_repair_quote", { p_job_id: jobId, p_amount_ore: price.ore, p_note: note });
  if (error) console.error("send quote failed", error.code, error.hint);
  else await notifyJob(supabase, jobId, "quote_sent");
  revalidatePath(`/${locale}/partner/jobs`);
  revalidatePath(`/${locale}/booking`);
  return redirect({ href: { ...back, query: { ...back.query, ...(error ? { error: "1" } : { done: "quote" }) } }, locale });
}

/** The customer approves or declines the shop's price. */
export async function answerQuote(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const quoteId = Number(formData.get("quoteId"));
  const approve = formData.get("answer") === "approve";
  const back = { pathname: "/booking" as const, query: { id: jobId } };
  if (!UUID.test(jobId) || !Number.isSafeInteger(quoteId) || quoteId <= 0) {
    return redirect({ href: { ...back, query: { ...back.query, error: "1" } }, locale });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("answer_repair_quote", { p_quote_id: quoteId, p_approve: approve });
  if (error) console.error("answer quote failed", error.code, error.hint);
  else {
    await notifyJob(supabase, jobId, approve ? "quote_approved" : "quote_declined");
    // A declined price means no repair; a new price needs a new payment of the right amount.
    if (approve) await releaseIfPriceChanged(jobId);
    else await releaseJobReservation(jobId);
  }
  revalidatePath(`/${locale}/booking`);
  revalidatePath(`/${locale}/partner/jobs`);
  return redirect({
    href: { ...back, query: { ...back.query, ...(error ? { error: "1" } : { done: approve ? "quoteApproved" : "quoteDeclined" }) } },
    locale,
  });
}

/** The customer, the shop or an admin writes a message on a booking. */
export async function postJobMessage(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const body = String(formData.get("body") ?? "").trim().slice(0, 2000);
  if (!UUID.test(jobId)) return redirect({ href: "/bookings", locale });
  const back = { pathname: "/booking" as const, query: { id: jobId } };
  if (!body) return redirect({ href: { ...back, query: { ...back.query, error: "message" } }, locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("post_repair_job_message", { p_job_id: jobId, p_body: body });
  if (error) console.error("job message failed", error.code, error.hint);
  revalidatePath(`/${locale}/booking`);
  return redirect({ href: { ...back, query: { ...back.query, ...(error ? { error: "1" } : { done: "message" }) } }, locale });
}

/** The customer rates a completed repair (once). */
export async function submitReview(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const rating = Number(formData.get("rating"));
  const comment = String(formData.get("comment") ?? "").trim().slice(0, 1000) || null;
  if (!UUID.test(jobId)) return redirect({ href: "/bookings", locale });
  const back = { pathname: "/booking" as const, query: { id: jobId } };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return redirect({ href: { ...back, query: { ...back.query, error: "rating" } }, locale });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_partner_review", { p_job_id: jobId, p_rating: rating, p_comment: comment });
  if (error) console.error("review failed", error.code, error.hint);
  revalidatePath(`/${locale}/booking`);
  revalidatePath(`/${locale}/repair-shop`);
  revalidatePath(`/${locale}/admin/reviews`);
  return redirect({ href: { ...back, query: { ...back.query, ...(error ? { error: "1" } : { done: "review" }) } }, locale });
}

/** An admin hides a review from the public pages, or shows it again. */
export async function setReviewHidden(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const reviewId = Number(formData.get("reviewId"));
  const hidden = formData.get("hidden") === "1";
  const show = String(formData.get("show") ?? "");
  const back =
    formData.get("back") === "admin"
      ? { pathname: "/admin/reviews" as const, query: ["low", "hidden"].includes(show) ? { show } : {} }
      : { pathname: "/booking" as const, query: { id: jobId } };
  if (!UUID.test(jobId) || !Number.isSafeInteger(reviewId) || reviewId <= 0) {
    return redirect({ href: "/admin/jobs", locale });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_partner_review_hidden", { p_review_id: reviewId, p_hidden: hidden });
  if (error) console.error("review hide failed", error.code, error.hint);
  revalidatePath(`/${locale}/booking`);
  revalidatePath(`/${locale}/repair-shop`);
  revalidatePath(`/${locale}/admin/reviews`);
  return redirect({ href: { ...back, query: { ...back.query, ...(error ? { error: "1" } : { done: hidden ? "reviewHidden" : "reviewShown" }) } }, locale });
}
