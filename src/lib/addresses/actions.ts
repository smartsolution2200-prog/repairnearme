"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { type AddressError, type AddressField, type AddressInput, readAddress, validateAddress } from "./validation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A sensible cap on saved addresses per person (not a business rule; guards against floods). */
const MAX_ADDRESSES = 20;

export type AddressState = {
  status: "idle" | "error";
  error?: "fixFields" | "tooMany" | "generic";
  fieldErrors?: Partial<Record<AddressField, AddressError>>;
  values?: AddressInput;
};

/** Saves a new address for the signed-in user. RLS makes it theirs. */
export async function addAddress(_prev: AddressState, formData: FormData): Promise<AddressState> {
  const locale = toLocale(formData.get("locale"));
  const values = readAddress((k) => formData.get(k));
  const result = await getUserAccess();
  if (!result) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/addresses` } }, locale });
  const fieldErrors = validateAddress(values);
  if (Object.keys(fieldErrors).length) return { status: "error", error: "fixFields", fieldErrors, values };

  const supabase = await createClient();
  const { count, error: countError } = await supabase
    .from("addresses")
    .select("id", { count: "exact", head: true })
    .eq("user_id", result.user.id);
  if (countError) {
    console.error("address count failed", countError.code);
    return { status: "error", error: "generic", values };
  }
  if ((count ?? 0) >= MAX_ADDRESSES) return { status: "error", error: "tooMany", values };

  const { data, error } = await supabase
    .from("addresses")
    .insert({ user_id: result.user.id, label: values.label || null, street: values.street, postcode: values.postcode, city: values.city, is_default: false })
    .select("id")
    .single();
  if (error || !data) {
    console.error("address insert failed", error?.code);
    return { status: "error", error: "generic", values };
  }
  // The first address, or one marked as default, becomes the default.
  if (values.isDefault || (count ?? 0) === 0) {
    const { error: defError } = await supabase.rpc("set_default_address", { p_address_id: data.id });
    if (defError) console.error("address default failed", defError.code);
  }
  revalidatePath(`/${locale}/addresses`);
  return redirect({ href: { pathname: "/addresses", query: { done: "added" } }, locale });
}

export async function makeDefaultAddress(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("addressId") ?? "");
  if (!UUID.test(id)) return redirect({ href: "/addresses", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_default_address", { p_address_id: id });
  if (error) console.error("address default failed", error.code);
  revalidatePath(`/${locale}/addresses`);
  return redirect({ href: { pathname: "/addresses", query: error ? { error: "1" } : { done: "default" } }, locale });
}

export async function deleteAddress(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("addressId") ?? "");
  if (!UUID.test(id)) return redirect({ href: "/addresses", locale });
  const supabase = await createClient();
  // RLS limits the delete to the user's own address.
  const { error } = await supabase.from("addresses").delete().eq("id", id);
  if (error) console.error("address delete failed", error.code);
  revalidatePath(`/${locale}/addresses`);
  return redirect({ href: { pathname: "/addresses", query: error ? { error: "1" } : { done: "deleted" } }, locale });
}
