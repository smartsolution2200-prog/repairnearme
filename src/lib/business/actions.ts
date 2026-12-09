"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { type CompanyError, type CompanyField, type CompanyInput, INVITE_ROLES, type InviteRole, deviceProblem, isInviteEmail, readCompany, readDevice, validateCompany } from "./validation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type CompanyState = {
  status: "idle" | "error";
  /** A key into Business.formErrors. */
  error?: "fixFields" | "notAllowed" | "generic";
  fieldErrors?: Partial<Record<CompanyField, CompanyError>>;
  values?: CompanyInput;
};

/** Registers a company (the user becomes its owner) or saves its details (owners and administrators). */
export async function saveCompany(_prev: CompanyState, formData: FormData): Promise<CompanyState> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("businessId") ?? "");
  const values = readCompany((k) => formData.get(k));
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/company` } }, locale });
  if (id && !UUID.test(id)) return { status: "error", error: "notAllowed", values };
  const fieldErrors = validateCompany(values);
  if (Object.keys(fieldErrors).length) return { status: "error", error: "fixFields", fieldErrors, values };

  const supabase = await createClient();
  const args = {
    p_name: values.name, p_cvr: values.cvr, p_street: values.street, p_postcode: values.postcode,
    p_city: values.city, p_invoice_email: values.invoiceEmail,
  };
  const { error } = id
    ? await supabase.rpc("update_business_account", { p_business_id: id, ...args })
    : await supabase.rpc("create_business_account", args);
  if (error) {
    if (error.code === "23505") return { status: "error", error: "fixFields", fieldErrors: { cvr: "cvrTaken" }, values };
    if (error.code === "42501") return { status: "error", error: "notAllowed", values };
    console.error("company save failed", error.code, error.hint);
    return { status: "error", error: "generic", values };
  }
  revalidatePath(`/${locale}/company`);
  return redirect({ href: { pathname: "/company", query: { done: id ? "saved" : "created" } }, locale });
}

function back(locale: ReturnType<typeof toLocale>, query: Record<string, string>) {
  revalidatePath(`/${locale}/company`);
  return redirect({ href: { pathname: "/company", query }, locale });
}

/** Owners invite administrators or employees; administrators invite employees. The database checks who may. */
export async function inviteCompanyMember(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const businessId = String(formData.get("businessId") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "") as InviteRole;
  if (!UUID.test(businessId) || !INVITE_ROLES.includes(role)) return back(locale, { error: "notAllowed" });
  if (!isInviteEmail(email)) return back(locale, { error: "inviteEmail" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("invite_business_member", { p_business_id: businessId, p_email: email, p_role: role });
  if (error) {
    if (error.hint === "already_member") return back(locale, { error: "alreadyMember" });
    if (error.hint === "already_invited") return back(locale, { error: "alreadyInvited" });
    if (error.code === "42501") return back(locale, { error: "notAllowed" });
    console.error("company invite failed", error.code);
    return back(locale, { error: "generic" });
  }
  return back(locale, { done: "invited" });
}

export async function revokeCompanyInvite(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const inviteId = String(formData.get("inviteId") ?? "");
  if (!UUID.test(inviteId)) return back(locale, { error: "notAllowed" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_business_invite", { p_invite_id: inviteId });
  if (error) console.error("company invite revoke failed", error.code);
  return back(locale, error ? { error: "generic" } : { done: "revoked" });
}

/** The invited person joins the company. The database checks the invite is for their email. */
export async function acceptCompanyInvite(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const inviteId = String(formData.get("inviteId") ?? "");
  if (!UUID.test(inviteId)) return back(locale, { error: "notAllowed" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_business_invite", { p_invite_id: inviteId });
  if (error) console.error("company invite accept failed", error.code);
  return back(locale, error ? { error: "generic" } : { done: "joined" });
}

/** Owners change a member's role or switch their access off or on. */
export async function updateCompanyMember(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const memberId = String(formData.get("memberId") ?? "");
  const role = String(formData.get("role") ?? "") as InviteRole;
  const active = formData.get("active") === "1";
  if (!UUID.test(memberId) || !INVITE_ROLES.includes(role)) return back(locale, { error: "notAllowed" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_business_member", { p_member_id: memberId, p_role: role, p_active: active });
  if (error) console.error("company member change failed", error.code);
  return back(locale, error ? { error: error.code === "42501" ? "notAllowed" : "generic" } : { done: "memberSaved" });
}

/** Owners and company administrators add or edit a company device. */
export async function saveCompanyDevice(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const businessId = String(formData.get("businessId") ?? "");
  const deviceId = String(formData.get("deviceId") ?? "");
  if (!UUID.test(businessId) || (deviceId && !UUID.test(deviceId))) return back(locale, { error: "notAllowed" });
  const d = readDevice((k) => formData.get(k));
  const bad = deviceProblem(d);
  if (bad) return back(locale, { error: bad === "label" ? "deviceLabel" : "deviceField" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_business_device", {
    p_business_id: businessId, p_device_id: deviceId || null, p_label: d.label, p_brand_slug: d.brand || null,
    p_device_model: d.deviceModel || null, p_serial_number: d.serialNumber || null, p_assigned_to: d.assignedTo || null, p_notes: d.notes || null,
  });
  if (error) {
    if (error.hint === "serial_taken") return back(locale, { error: "serialTaken" });
    if (error.code === "42501") return back(locale, { error: "notAllowed" });
    console.error("company device save failed", error.code, error.hint);
    return back(locale, { error: "generic" });
  }
  return back(locale, { done: deviceId ? "deviceSaved" : "deviceAdded" });
}

/** Retire a device (it keeps its repair history) or bring it back. */
export async function setCompanyDeviceActive(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const deviceId = String(formData.get("deviceId") ?? "");
  if (!UUID.test(deviceId)) return back(locale, { error: "notAllowed" });
  const active = formData.get("active") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_business_device_active", { p_device_id: deviceId, p_active: active });
  if (error) console.error("company device active failed", error.code);
  return back(locale, error ? { error: error.code === "42501" ? "notAllowed" : "generic" } : { done: active ? "deviceRestored" : "deviceRetired" });
}
