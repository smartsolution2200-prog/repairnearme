import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, type CurrentUser } from "./user";
import {
  canAccess,
  parsePartnerMemberships,
  parsePlatformRoles,
  type Access,
  type Area,
} from "./roles";

export type UserAccess = { user: CurrentUser; access: Access };

/**
 * The signed-in user and their roles, read on the server with the user's own
 * session, so RLS limits the rows to their own roles and partner teams.
 * Cached for the duration of one request.
 */
export const getUserAccess = cache(async (): Promise<UserAccess | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const [roles, members] = await Promise.all([
    supabase.from("user_roles").select("role_code").eq("user_id", user.id),
    supabase
      .from("partner_employees")
      .select("role, partner:partners(id, display_name, status)")
      .eq("user_id", user.id)
      .eq("active", true),
  ]);
  // Fail closed: if a lookup fails, the user gets no extra roles.
  if (roles.error) console.error("user_roles lookup failed", roles.error.code);
  if (members.error) console.error("partner_employees lookup failed", members.error.code);

  return {
    user,
    access: {
      platformRoles: roles.error ? [] : parsePlatformRoles(roles.data),
      partners: members.error ? [] : parsePartnerMemberships(members.data),
    },
  };
});

const areaPath: Record<Area, string> = {
  customer: "/account",
  partner: "/partner",
  admin: "/admin",
};

/**
 * Server-side guard for an area page. Visitors are sent to log in and come
 * back afterwards. Signed-in users without access:
 *   - admin: 404, so the admin area is not revealed to other users;
 *   - partner: returns { allowed: false } so the page can explain.
 */
export async function requireArea(
  area: Area,
  locale: Locale,
): Promise<UserAccess & { allowed: boolean }> {
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}${areaPath[area]}` } },
      locale,
    });
  }
  const allowed = canAccess(result.access, area);
  if (!allowed && area === "admin") notFound();
  return { ...result, allowed };
}
