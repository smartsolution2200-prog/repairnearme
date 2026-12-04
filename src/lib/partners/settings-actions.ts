"use server";

import { revalidatePath } from "next/cache";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { geocode } from "@/lib/search/geocode";
import { SITE } from "@/lib/site";
import {
  type AddressErrors,
  type AddressValues,
  type DayHours,
  type HoursErrors,
  type ProfileErrors,
  type ProfileValues,
  readAddress,
  readHours,
  readProfile,
  toEwkt,
  validateAddress,
  validateHours,
  validateProfile,
} from "./settings";

type Base = {
  status: "idle" | "saved" | "error";
  /** Form-level problem, a key into Partners.settings.errors. */
  error?: "fixFields" | "notAllowed" | "addressNotFound" | "lookupUnavailable" | "generic";
};
export type ProfileState = Base & { fieldErrors?: ProfileErrors; values?: ProfileValues };
export type AddressState = Base & { fieldErrors?: AddressErrors; values?: AddressValues };
export type HoursState = Base & { dayErrors?: HoursErrors; values?: DayHours[] };

/**
 * The partner this form is for, if the signed-in user is an active owner or
 * manager of it. RLS enforces the same rule again on every write.
 */
async function managedPartner(formData: FormData): Promise<string | null> {
  const id = String(formData.get("partnerId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const result = await getUserAccess();
  const m = result?.access.partners.find((p) => p.partnerId === id);
  return m && (m.role === "owner" || m.role === "manager") ? id : null;
}

function done(formData: FormData) {
  const locale = toLocale(formData.get("locale"));
  revalidatePath(`/${locale}/partner`);
  revalidatePath(`/${locale}/partner/settings`);
}

export async function saveProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const partnerId = await managedPartner(formData);
  if (!partnerId) return { status: "error", error: "notAllowed" };
  const values = readProfile((k) => formData.get(k));
  const fieldErrors = validateProfile(values);
  if (Object.keys(fieldErrors).length) return { status: "error", error: "fixFields", fieldErrors, values };

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("partners")
    .update(
      {
        display_name: values.displayName,
        email: values.email,
        phone: values.phone || null,
        website: values.website || null,
        description: values.description || null,
        offers_dropoff: values.offersDropoff,
        offers_pickup: values.offersPickup,
        offers_home_visit: values.offersHomeVisit,
      },
      { count: "exact" },
    )
    .eq("id", partnerId);
  if (error || count !== 1) {
    console.error("partner profile save failed", error?.code, count);
    return { status: "error", error: "generic", values };
  }
  done(formData);
  return { status: "saved", values };
}

export async function saveAddress(_prev: AddressState, formData: FormData): Promise<AddressState> {
  const partnerId = await managedPartner(formData);
  if (!partnerId) return { status: "error", error: "notAllowed" };
  const values = readAddress((k) => formData.get(k));
  const fieldErrors = validateAddress(values, SITE.partnerServiceRadiiKm);
  if (Object.keys(fieldErrors).length) return { status: "error", error: "fixFields", fieldErrors, values };

  const place = await geocode(`${values.street}, ${values.postcode} ${values.city}`);
  if (place.status === "unavailable") return { status: "error", error: "lookupUnavailable", values };
  if (place.status === "not_found") {
    return { status: "error", error: "addressNotFound", fieldErrors: { street: "required" }, values };
  }
  const point = toEwkt(place.lat, place.lng);

  const supabase = await createClient();
  const [loc, area] = await Promise.all([
    supabase.from("partner_locations").select("id").eq("partner_id", partnerId).order("created_at").limit(1),
    supabase.from("service_areas").select("id").eq("partner_id", partnerId).order("created_at").limit(1),
  ]);
  if (loc.error || area.error) {
    console.error("partner address lookup failed", loc.error?.code, area.error?.code);
    return { status: "error", error: "generic", values };
  }

  const address = { street: values.street, postcode: values.postcode, city: values.city, location: point };
  const locSave = loc.data[0]
    ? await supabase.from("partner_locations").update(address).eq("id", loc.data[0].id)
    : await supabase.from("partner_locations").insert({ ...address, partner_id: partnerId });
  // The service area is centred on the shop.
  const areaRow = { center: point, radius_km: values.radiusKm, active: true };
  const areaSave = locSave.error
    ? null
    : area.data[0]
      ? await supabase.from("service_areas").update(areaRow).eq("id", area.data[0].id)
      : await supabase.from("service_areas").insert({ ...areaRow, partner_id: partnerId });
  if (locSave.error || !areaSave || areaSave.error) {
    console.error("partner address save failed", locSave.error?.code, areaSave?.error?.code);
    return { status: "error", error: "generic", values };
  }
  done(formData);
  return { status: "saved", values };
}

export async function saveHours(_prev: HoursState, formData: FormData): Promise<HoursState> {
  const partnerId = await managedPartner(formData);
  if (!partnerId) return { status: "error", error: "notAllowed" };
  const values = readHours((k) => formData.get(k));
  const dayErrors = validateHours(values);
  if (Object.keys(dayErrors).length) return { status: "error", error: "fixFields", dayErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from("partner_opening_hours").upsert(
    values.map((d) => ({
      partner_id: partnerId,
      weekday: d.weekday,
      closed: d.closed,
      opens_at: d.opensAt,
      closes_at: d.closesAt,
    })),
    { onConflict: "partner_id,weekday" },
  );
  if (error) {
    console.error("opening hours save failed", error.code);
    return { status: "error", error: "generic", values };
  }
  done(formData);
  return { status: "saved", values };
}
