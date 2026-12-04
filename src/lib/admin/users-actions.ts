"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * An admin marks a user's email as confirmed, for when the confirmation email
 * did not arrive. Checked here and again by admin_confirm_email() in the
 * database, which also writes the audit log.
 */
export async function confirmUserEmail(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) {
    return redirect({ href: "/", locale });
  }
  const userId = String(formData.get("userId") ?? "");
  const q = String(formData.get("q") ?? "").slice(0, 100);
  const show = formData.get("show") === "all" ? "all" : "unconfirmed";
  const back = (extra: Record<string, string>) =>
    redirect({ href: { pathname: "/admin/users", query: { ...(q ? { q } : {}), show, ...extra } }, locale });
  if (!UUID.test(userId)) return back({ error: "1" });

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_confirm_email", { p_user_id: userId });
  if (error) {
    console.error("admin confirm email failed", error.code);
    return back({ error: "1" });
  }
  revalidatePath(`/${locale}/admin/users`);
  return back({ done: "1" });
}
