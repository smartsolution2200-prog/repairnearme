"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function back(locale: ReturnType<typeof toLocale>, query: Record<string, string>) {
  revalidatePath(`/${locale}/admin/service-areas`);
  return redirect({ href: { pathname: "/admin/service-areas", query }, locale });
}

/**
 * Admins change a shop's pickup and home visit distance, or switch the area off or on.
 * The distance must be one of the platform's distances (SITE.partnerServiceRadiiKm). RLS (admin policies) checks again.
 */
export async function saveServiceArea(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("id") ?? "");
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  const radius = Number(formData.get("radiusKm"));
  const active = formData.get("active") === "1";
  if (!UUID.test(id) || !(SITE.partnerServiceRadiiKm as readonly number[]).includes(radius)) return back(locale, { error: "generic" });
  const supabase = await createClient();
  const { error, count } = await supabase.from("service_areas").update({ radius_km: radius, active }, { count: "exact" }).eq("id", id);
  if (error || count !== 1) {
    console.error("service area save failed", error?.code, count);
    return back(locale, { error: "generic" });
  }
  return back(locale, { done: "saved" });
}
