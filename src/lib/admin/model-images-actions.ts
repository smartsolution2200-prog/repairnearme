"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { CATALOGUE_TAG } from "@/lib/catalogue";
import { looksLikeImage, MODEL_IMAGE_TYPES, modelImagePath, modelImageProblem } from "./model-images";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;
const BUCKET = "model-images";

function back(locale: ReturnType<typeof toLocale>, brand: string, query: Record<string, string>) {
  revalidatePath(`/${locale}/admin/models`);
  return redirect({ href: { pathname: "/admin/models", query: { ...(SLUG.test(brand) ? { brand } : {}), ...query } }, locale });
}

async function isAdmin() {
  const access = await getUserAccess();
  return Boolean(access?.access.platformRoles.includes("admin"));
}

/** Adds or replaces a model's picture. Storage and table rules let only admins do this. */
export async function saveModelImage(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const brand = String(formData.get("brand") ?? "");
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const modelId = String(formData.get("modelId") ?? "");
  if (!UUID.test(modelId)) return back(locale, brand, { error: "generic" });
  const file = formData.get("image");
  const f = file instanceof File ? file : null;
  const problem = modelImageProblem(f);
  if (problem || !f) return back(locale, brand, { error: problem ?? "imageMissing", model: modelId });
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (!looksLikeImage(bytes, f.type)) return back(locale, brand, { error: "imageType", model: modelId });

  const supabase = await createClient();
  const old = await supabase.from("device_models").select("image_path").eq("id", modelId).maybeSingle();
  if (old.error || !old.data) return back(locale, brand, { error: "generic" });
  const path = modelImagePath(modelId, f.type as keyof typeof MODEL_IMAGE_TYPES);
  const up = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: f.type, cacheControl: "31536000", upsert: false });
  if (up.error) {
    console.error("model image upload failed", up.error.message);
    return back(locale, brand, { error: "generic", model: modelId });
  }
  const { error, count } = await supabase.from("device_models").update({ image_path: path }, { count: "exact" }).eq("id", modelId);
  if (error || count !== 1) {
    console.error("model image save failed", error?.code, count);
    await supabase.storage.from(BUCKET).remove([path]);
    return back(locale, brand, { error: "generic", model: modelId });
  }
  if (old.data.image_path) await supabase.storage.from(BUCKET).remove([old.data.image_path as string]);
  updateTag(CATALOGUE_TAG);
  return back(locale, brand, { done: "saved", model: modelId });
}

/** Removes a model's picture. */
export async function removeModelImage(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const brand = String(formData.get("brand") ?? "");
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const modelId = String(formData.get("modelId") ?? "");
  if (!UUID.test(modelId)) return back(locale, brand, { error: "generic" });
  const supabase = await createClient();
  const old = await supabase.from("device_models").select("image_path").eq("id", modelId).maybeSingle();
  if (old.error || !old.data) return back(locale, brand, { error: "generic" });
  const { error } = await supabase.from("device_models").update({ image_path: null }).eq("id", modelId);
  if (error) {
    console.error("model image remove failed", error.code);
    return back(locale, brand, { error: "generic", model: modelId });
  }
  if (old.data.image_path) await supabase.storage.from(BUCKET).remove([old.data.image_path as string]);
  updateTag(CATALOGUE_TAG);
  return back(locale, brand, { done: "removed", model: modelId });
}
