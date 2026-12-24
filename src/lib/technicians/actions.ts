"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { sendTechnicianApplicationMails, sendTechnicianStatusMail } from "./mail";
import {
  TECH_FILE_TYPES, type TechErrors, type TechValues, checkTechFiles, looksLikeTechFile,
  readTechnicianApplication, toApplicationPayload, validateTechnicianApplication,
} from "./validation";

export type TechApplyState = {
  status: "idle" | "error";
  error?: "exists" | "skills" | "files" | "generic";
  fieldErrors?: TechErrors;
  values?: TechValues;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A signed-in person sends their technician application (status "applied"). */
export async function submitTechnicianApplication(_prev: TechApplyState, formData: FormData): Promise<TechApplyState> {
  const locale = toLocale(formData.get("locale"));
  if (!(await getUserAccess())) {
    return redirect({ href: { pathname: "/login", query: { next: `/${locale}/become-technician` } }, locale });
  }
  const values = readTechnicianApplication((k) => formData.get(k), (k) => formData.getAll(k));
  const fieldErrors = validateTechnicianApplication(values);
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileCheck = checkTechFiles(files);
  if (fileCheck !== "ok") fieldErrors.files = fileCheck === "tooMany" ? "tooMany" : "invalid";
  if (Object.keys(fieldErrors).length) return { status: "error", fieldErrors, values };

  // Check the file contents before anything is stored.
  const docs: { bytes: Uint8Array; type: keyof typeof TECH_FILE_TYPES }[] = [];
  for (const f of files) {
    const type = f.type as keyof typeof TECH_FILE_TYPES;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!looksLikeTechFile(bytes, type)) return { status: "error", fieldErrors: { files: "invalid" }, values };
    docs.push({ bytes, type });
  }

  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("submit_technician_application", { p: toApplicationPayload(values) });
  if (error || typeof id !== "string") {
    console.error("technician application", error?.code, error?.hint);
    return { status: "error", error: error?.hint === "exists" ? "exists" : error?.hint === "skills" ? "skills" : "generic", values };
  }
  const paths: string[] = [];
  for (const [i, d] of docs.entries()) {
    const path = `applications/${id}/f${i + 1}-${Date.now().toString(36)}.${TECH_FILE_TYPES[d.type]}`;
    const up = await supabase.storage.from("technician-files").upload(path, d.bytes, { contentType: d.type });
    if (up.error) console.error("technician file", up.error.message);
    else paths.push(path);
  }
  let filesFailed = paths.length < docs.length;
  if (paths.length) {
    const set = await supabase.rpc("set_technician_application_files", { p_application: id, p_paths: paths });
    if (set.error) {
      console.error("technician files", set.error.code);
      filesFailed = true;
    }
  }
  after(() => sendTechnicianApplicationMails(id));
  revalidatePath(`/${locale}/admin/technicians/applications`);
  return redirect({ href: { pathname: "/become-technician", query: filesFailed ? { sent: "1", files: "failed" } : { sent: "1" } }, locale });
}

/** Admin: notes, test result, record seen, start level or the next step. (The technician signs the contract.) */
export async function reviewTechnicianApplication(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("applicationId") ?? "");
  const action = String(formData.get("action") ?? "");
  const back = (query: Record<string, string>) =>
    redirect({ href: { pathname: "/admin/technicians/applications", query: { ...(UUID.test(id) ? { open: id } : {}), ...query } }, locale });
  const me = await getUserAccess();
  if (!me?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  if (!UUID.test(id) || !["notes", "test", "record", "level", "status"].includes(action)) return back({ result: "failed" });
  const partner = String(formData.get("partnerId") ?? "");
  const supabase = await createClient();
  if (action === "level") {
    const level = await supabase.rpc("admin_set_technician_level", {
      p_application: id, p_types: formData.getAll("types").map(String).slice(0, 100), p_max: Number.parseInt(String(formData.get("max") ?? ""), 10) || null,
    });
    if (level.error) console.error("technician level", level.error.code, level.error.hint);
    revalidatePath(`/${locale}/admin/technicians/applications`);
    return back({ result: level.error ? (level.error.hint === "level" ? "level" : "failed") : "saved" });
  }
  const { data, error } = await supabase.rpc("admin_review_technician_application", {
    p_application: id,
    p_action: action,
    p_value: String(formData.get("value") ?? "").slice(0, 20) || null,
    p_note: String(formData.get("note") ?? "").slice(0, 4000) || null,
    p_partner: UUID.test(partner) ? partner : null,
  });
  if (error) {
    console.error("technician review", action, error.code, error.hint);
    return back({ result: ["requirements", "partner", "transition", "closed"].includes(error.hint ?? "") ? error.hint! : "failed" });
  }
  const row = (data as { status_changed: boolean }[] | null)?.[0];
  if (row?.status_changed) after(() => sendTechnicianStatusMail(id));
  revalidatePath(`/${locale}/admin/technicians/applications`);
  revalidatePath(`/${locale}/admin/technicians`);
  return back({ result: "saved" });
}
