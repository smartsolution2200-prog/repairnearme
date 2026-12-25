"use server";

import { revalidatePath, updateTag } from "next/cache";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { CATALOGUE_TAG } from "@/lib/catalogue";
import { categoryImagePath, looksLikeImage, type MODEL_IMAGE_TYPES, type ModelImageProblem, modelImageProblem } from "./model-images";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BUCKET = "category-images";

export type CategoryImageState = { done?: "saved" | "removed"; error?: ModelImageProblem | "generic" };

/** Adds, replaces or removes a main category's picture. Storage and table rules let only admins do this. */
export async function setCategoryImage(_: CategoryImageState, form: FormData): Promise<CategoryImageState> {
  const access = await getUserAccess();
  const id = String(form.get("id") ?? "");
  if (!access?.access.platformRoles.includes("admin") || !UUID.test(id)) return { error: "generic" };

  const supabase = await createClient();
  const old = await supabase.from("main_categories").select("image_path").eq("id", id).maybeSingle();
  if (old.error || !old.data) return { error: "generic" };

  let path: string | null = null;
  if (form.get("remove") !== "1") {
    const file = form.get("image");
    const f = file instanceof File ? file : null;
    const problem = modelImageProblem(f);
    if (problem || !f) return { error: problem ?? "imageMissing" };
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!looksLikeImage(bytes, f.type)) return { error: "imageType" };
    path = categoryImagePath(id, f.type as keyof typeof MODEL_IMAGE_TYPES);
    const up = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: f.type, cacheControl: "31536000", upsert: false });
    if (up.error) {
      console.error("category image upload failed", up.error.message);
      return { error: "generic" };
    }
  }
  const { error, count } = await supabase.from("main_categories").update({ image_path: path }, { count: "exact" }).eq("id", id);
  if (error || count !== 1) {
    console.error("category image save failed", error?.code, count);
    if (path) await supabase.storage.from(BUCKET).remove([path]);
    return { error: "generic" };
  }
  if (old.data.image_path) await supabase.storage.from(BUCKET).remove([old.data.image_path as string]);
  updateTag(CATALOGUE_TAG);
  revalidatePath(`/${toLocale(form.get("locale"))}/admin/category-pictures`);
  return { done: path ? "saved" : "removed" };
}
