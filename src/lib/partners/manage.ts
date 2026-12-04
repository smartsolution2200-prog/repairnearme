import "server-only";
import { getUserAccess } from "@/lib/auth/access";

/**
 * The partner this form is for, if the signed-in user is an active owner or
 * manager of it. RLS enforces the same rule again on every write.
 */
export async function managedPartner(formData: FormData): Promise<string | null> {
  const id = String(formData.get("partnerId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const result = await getUserAccess();
  const m = result?.access.partners.find((p) => p.partnerId === id);
  return m && (m.role === "owner" || m.role === "manager") ? id : null;
}


/** The partner this form is for, if the signed-in user is an active owner of it. */
export async function ownedPartner(formData: FormData): Promise<string | null> {
  const id = String(formData.get("partnerId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const result = await getUserAccess();
  const m = result?.access.partners.find((p) => p.partnerId === id);
  return m?.role === "owner" ? id : null;
}
