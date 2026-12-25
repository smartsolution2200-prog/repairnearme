"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";
import { geocode } from "@/lib/search/geocode";
import {
  type ApplicationErrors,
  type ApplicationValues,
  readApplication,
  validateApplication,
} from "./validation";

export type ApplicationState = {
  status: "idle" | "error";
  /** Form-level problem, a key into Partners.apply.errors. */
  error?: "addressNotFound" | "lookupUnavailable" | "cvrTaken" | "pendingExists" | "generic";
  fieldErrors?: ApplicationErrors;
  values?: ApplicationValues;
};

/** Partner application. The database makes it pending and the applicant its owner. */
export async function submitApplication(
  _prev: ApplicationState,
  formData: FormData,
): Promise<ApplicationState> {
  const locale = toLocale(formData.get("locale"));
  const signedIn = await getUserAccess();
  if (!signedIn) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/partner/apply` } },
      locale,
    });
  }

  const values = readApplication((k) => formData.get(k), formData.getAll("trades"), SITE.partnerServiceRadiiKm);
  const fieldErrors = validateApplication(values);
  if (Object.keys(fieldErrors).length) return { status: "error", fieldErrors, values };

  // The shop's position comes from its address; partners never type coordinates.
  const place = await geocode(`${values.street}, ${values.postcode} ${values.city}`);
  if (place.status === "unavailable") return { status: "error", error: "lookupUnavailable", values };
  if (place.status === "not_found") {
    return { status: "error", error: "addressNotFound", fieldErrors: { street: "required" }, values };
  }

  const supabase = await createClient();
  const { data: partnerId, error } = await supabase.rpc("submit_partner_application", {
    p_legal_name: values.legalName,
    p_display_name: values.displayName,
    p_cvr: values.cvr,
    p_email: values.email,
    p_phone: values.phone,
    p_website: values.website,
    p_description: values.description,
    p_contact_name: values.contactName,
    p_street: values.street,
    p_postcode: values.postcode,
    p_city: values.city,
    p_lat: place.lat,
    p_lng: place.lng,
    p_offers_dropoff: values.offersDropoff,
    p_offers_pickup: values.offersPickup,
    p_offers_home_visit: values.offersHomeVisit,
  });
  if (error) {
    const key =
      error.code === "23505" ? "cvrTaken" : error.code === "P0001" ? "pendingExists" : "generic";
    if (key === "generic") console.error("partner application failed", error.code);
    return { status: "error", error: key, values };
  }

  // The repairs and working area decide which customer requests they will see.
  const trades = await supabase.rpc("set_application_trades", { p_partner_id: partnerId, p_category_slugs: values.trades, p_radius_km: values.radiusKm });
  if (trades.error) console.error("application trades failed", trades.error.code);

  revalidatePath(`/${locale}/partner`);
  return redirect({ href: { pathname: "/partner", query: { applied: "1" } }, locale });
}

const REVIEW_STATUSES = ["approved", "rejected", "suspended"] as const;
type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/**
 * Admin review: approve, reject, suspend or reactivate (approve again).
 * Checked here and, independently, by RLS and the partners_guard trigger.
 */
export async function reviewPartner(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) {
    return redirect({ href: "/", locale });
  }
  const id = String(formData.get("partnerId") ?? "");
  const status = String(formData.get("status") ?? "") as ReviewStatus;
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 1000) || null;
  const back = String(formData.get("back") ?? "pending");
  if (!/^[0-9a-f-]{36}$/.test(id) || !REVIEW_STATUSES.includes(status)) {
    return redirect({ href: { pathname: "/admin/partners", query: { status: back, error: "1" } }, locale });
  }

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("partners")
    .update({ status, status_reason: status === "approved" ? null : reason }, { count: "exact" })
    .eq("id", id);
  if (error || count !== 1) console.error("partner review failed", error?.code, count);

  revalidatePath(`/${locale}/admin/partners`);
  return redirect({
    href: {
      pathname: "/admin/partners",
      query: error || count !== 1 ? { status: back, error: error?.hint === "contract" ? "contract" : "1" } : { status: back, done: status },
    },
    locale,
  });
}
