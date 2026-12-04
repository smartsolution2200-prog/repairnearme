import "server-only";
import { createClient } from "@/lib/supabase/server";
import { type Company, MEMBERSHIP_SELECT, toCompanies } from "./validation";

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
