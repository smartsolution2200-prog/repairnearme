"use server";

import { revalidatePath } from "next/cache";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { ownedPartner } from "./manage";
import { type InviteErrors, readInvite, readMemberRole } from "./team";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type TeamState = {
  status: "idle" | "saved" | "error";
  /** A key into Partners.team.errors. */
  error?: "fixFields" | "notAllowed" | "alreadyInvited" | "alreadyMember" | "lastOwner" | "notFound" | "generic";
  fieldErrors?: InviteErrors;
  values?: { email: string; role: string };
};

function done(formData: FormData) {
  const locale = toLocale(formData.get("locale"));
  revalidatePath(`/${locale}/partner`);
  revalidatePath(`/${locale}/partner/team`);
}

/** An owner invites a person by email as manager or technician. */
export async function invitePerson(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const partnerId = await ownedPartner(formData);
  if (!partnerId) return { status: "error", error: "notAllowed" };
  const { email, role, errors } = readInvite((k) => formData.get(k));
  const values = { email, role: role ?? "" };
  if (Object.keys(errors).length || !role) return { status: "error", error: "fixFields", fieldErrors: errors, values };

  const supabase = await createClient();
  const team = await supabase.rpc("partner_team", { p_partner_id: partnerId });
  if (team.error) {
    console.error("partner team lookup failed", team.error.code);
    return { status: "error", error: "generic", values };
  }
  const rows = (team.data ?? []) as { email: string | null; active: boolean }[];
  if (rows.some((m) => m.active && m.email?.toLowerCase() === email)) {
    return { status: "error", error: "alreadyMember", fieldErrors: { email: "emailInvalid" }, values };
  }
  const { error } = await supabase.from("partner_invites").insert({ partner_id: partnerId, email, role });
  if (error) {
    if (error.code === "23505") return { status: "error", error: "alreadyInvited", values };
    console.error("partner invite failed", error.code);
    return { status: "error", error: "generic", values };
  }
  done(formData);
  return { status: "saved", values: { email: "", role: "" } };
}

/** An owner withdraws an open invite. */
export async function revokeInvite(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const partnerId = await ownedPartner(formData);
  const inviteId = String(formData.get("inviteId") ?? "");
  if (!partnerId || !UUID.test(inviteId)) return { status: "error", error: "notAllowed" };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("partner_invites")
    .update({ revoked_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", inviteId)
    .eq("partner_id", partnerId)
    .is("accepted_at", null)
    .is("revoked_at", null);
  if (error || count !== 1) {
    console.error("partner invite revoke failed", error?.code, count);
    return { status: "error", error: error ? "generic" : "notFound" };
  }
  done(formData);
  return { status: "saved" };
}

/** An owner changes a member's role or switches their access off or on. */
export async function updateMember(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const partnerId = await ownedPartner(formData);
  const memberId = String(formData.get("memberId") ?? "");
  if (!partnerId || !UUID.test(memberId)) return { status: "error", error: "notAllowed" };
  const change: { role?: string; active?: boolean } = {};
  if (formData.has("role")) {
    const role = readMemberRole(formData.get("role"));
    if (!role) return { status: "error", error: "generic" };
    change.role = role;
  }
  const active = formData.get("active");
  if (active === "true" || active === "false") change.active = active === "true";
  if (!Object.keys(change).length) return { status: "error", error: "generic" };

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("partner_employees")
    .update(change, { count: "exact" })
    .eq("id", memberId)
    .eq("partner_id", partnerId);
  if (error) {
    if (error.code === "P0001" && error.hint === "last_owner") return { status: "error", error: "lastOwner" };
    console.error("partner member update failed", error.code);
    return { status: "error", error: "generic" };
  }
  if (count !== 1) return { status: "error", error: "notFound" };
  done(formData);
  return { status: "saved" };
}

/** The invited person accepts an invite sent to their own email address. */
export async function acceptInvite(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const inviteId = String(formData.get("inviteId") ?? "");
  if (!UUID.test(inviteId)) return { status: "error", error: "notFound" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_partner_invite", { p_invite_id: inviteId });
  if (error) {
    if (error.code === "P0002") return { status: "error", error: "notFound" };
    console.error("accept invite failed", error.code);
    return { status: "error", error: "generic" };
  }
  done(formData);
  return { status: "saved" };
}
