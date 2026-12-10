"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { JOB_MEDIA_MAX, JOB_MEDIA_STAGES, JOB_MEDIA_TYPES, looksLikeMedia } from "./media";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function back(locale: ReturnType<typeof toLocale>, jobId: string, media?: string) {
  revalidatePath(`/${locale}/booking`);
  return redirect({ href: { pathname: "/booking", query: { id: jobId, ...(media ? { media } : {}) }}, locale });
}

/** Adds a photo or video to a repair. Storage rules and add_job_media allow only the shop and admins. */
export async function addJobMedia(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  if (!UUID.test(jobId)) return redirect({ href: "/", locale });
  const stage = JOB_MEDIA_STAGES.find((s) => s === formData.get("stage")) ?? "other";
  const f = formData.get("file");
  const file = f instanceof File && f.size > 0 ? f : null;
  const type = file?.type as keyof typeof JOB_MEDIA_TYPES | undefined;
  if (!file || !type || !(type in JOB_MEDIA_TYPES)) return back(locale, jobId, "type");
  if (file.size > JOB_MEDIA_MAX) return back(locale, jobId, "size");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeMedia(bytes, type)) return back(locale, jobId, "type");
  const [ext, kind] = JOB_MEDIA_TYPES[type];
  const path = `jobs/${jobId}/${stage}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const supabase = await createClient();
  const up = await supabase.storage.from("job-media").upload(path, bytes, { contentType: type });
  if (up.error) {
    console.error("job media upload failed", up.error.message);
    return back(locale, jobId, "failed");
  }
  const { error } = await supabase.rpc("add_job_media", {
    p_job_id: jobId, p_stage: stage, p_kind: kind, p_path: path, p_note: String(formData.get("note") ?? "") || null,
  });
  if (error) {
    console.error("job media record failed", error.code);
    return back(locale, jobId, "failed");
  }
  return back(locale, jobId, "added");
}

/** The shop marks the repair as paid at the shop (or undoes it). No money moves here. */
export async function setJobPaid(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  if (!UUID.test(jobId)) return redirect({ href: "/", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_job_paid", { p_job_id: jobId, p_paid: formData.get("paid") === "1" });
  if (error) console.error("job paid failed", error.code);
  const partnerId = String(formData.get("partnerId") ?? "");
  if (formData.get("back") === "board" && UUID.test(partnerId)) {
    revalidatePath(`/${locale}/partner/board`);
    return redirect({ href: { pathname: "/partner/board", query: { id: partnerId } }, locale });
  }
  return back(locale, jobId, error ? "failed" : undefined);
}
