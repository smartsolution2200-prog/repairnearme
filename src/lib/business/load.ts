import "server-only";
import { createClient } from "@/lib/supabase/server";
import { type Company, type CompanyDevice, DEVICE_SELECT, MEMBERSHIP_SELECT, toCompanies, toDevice } from "./validation";

/** The companies the user is an active member of. RLS limits rows to the user's own companies. */
export async function myCompanies(userId: string): Promise<Company[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("business_employees")
    .select(MEMBERSHIP_SELECT)
    .eq("user_id", userId)
    .eq("active", true);
  if (error) {
    console.error("company memberships load failed", error.code);
    return null;
  }
  return toCompanies((data ?? []) as Record<string, unknown>[]);
}

/** Devices of the given companies (RLS: only companies the user belongs to). */
export async function companyDevices(businessIds: string[], activeOnly = false): Promise<CompanyDevice[] | null> {
  if (!businessIds.length) return [];
  const supabase = await createClient();
  let q = supabase.from("business_devices").select(DEVICE_SELECT).in("business_id", businessIds).order("label");
  if (activeOnly) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) {
    console.error("company devices load failed", error.code);
    return null;
  }
  return ((data ?? []) as Record<string, unknown>[]).map(toDevice);
}
