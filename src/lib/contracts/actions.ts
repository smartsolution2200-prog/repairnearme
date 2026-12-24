"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { getUserAccess } from "@/lib/auth/access";
import { toLocale } from "@/lib/auth/redirects";
import { kioskKeyHash } from "@/lib/kiosk/session";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { Signature } from "./load";
import { sendReadyToSign, sendSignedContract } from "./mail";
import { isContractKind } from "./text";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SignState = { error?: "name" | "accept" | "changed" | "generic"; name?: string };

const logMail = (e: unknown) => console.error("contract mail failed", e instanceof Error ? e.message : "error");

/** A shop owner, a technician, or a kiosk on its own device signs. The database checks who may sign what. */
export async function signContract(_prev: SignState, formData: FormData): Promise<SignState> {
  const locale = toLocale(formData.get("locale"));
  const kind = formData.get("kind");
  const subject = String(formData.get("subject") ?? "");
  const version = String(formData.get("version") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 200);
  if (!isContractKind(kind) || !UUID.test(subject) || !UUID.test(version)) return { error: "generic", name };
  if (name.length < 3) return { error: "name", name };
  if (formData.get("accept") !== "1") return { error: "accept", name };

  // A kiosk has no login: its key is checked here and its rights come from the key.
  const hash = kind === "kiosk" ? await kioskKeyHash() : null;
  const db = kind === "kiosk" ? createServiceClient() : await createClient();
  if (!db || (kind === "kiosk" && !hash)) return { error: "generic", name };
  const sign = { p_version: version, p_name: name, p_accept: true, p_locale: locale };
  const { data: id, error } = hash
    ? await db.rpc("kiosk_sign_contract", { p_key_hash: hash, ...sign })
    : await db.rpc("sign_contract", { p_kind: kind, p_subject: subject, ...sign });
  if (error) {
    console.error("contract sign failed", kind, error.code, error.hint);
    const changed = ["changed", "signed", "unchecked"].includes(error.hint ?? "");
    return { error: changed ? "changed" : error.hint === "name" ? "name" : "generic", name };
  }
  const copy = hash
    ? await db.rpc("kiosk_contract_signature", { p_key_hash: hash, p_id: id })
    : await db.rpc("contract_signature", { p_id: id });
  if (copy.error) console.error("contract copy failed", copy.error.code);
  const signature = copy.data as Signature | null;
  if (signature) after(() => sendSignedContract(signature).catch(logMail));
  revalidatePath("/[locale]", "layout");
  return {};
}

/** Admin: save a text, open it for signing, or record the ID or CVR check. */
export async function adminContractAction(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await getUserAccess())?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  const back = (query: Record<string, string>) => {
    revalidatePath(`/${locale}/admin/contracts`);
    return redirect({ href: { pathname: "/admin/contracts", query }, locale });
  };
  const what = String(formData.get("what") ?? "");
  const kind = formData.get("kind");
  const id = String(formData.get("id") ?? "");
  const text = (k: string, max: number) => String(formData.get(k) ?? "").slice(0, max);
  if (!isContractKind(kind) || (what !== "save" && !UUID.test(id))) return back({ error: "generic" });
  const supabase = await createClient();
  const call = () => {
    if (what === "save") return supabase.rpc("admin_save_contract", { p_kind: kind, p_body_da: text("bodyDa", 60_000), p_body_en: text("bodyEn", 60_000) });
    if (what === "open" && formData.get("sure") === "1") return supabase.rpc("admin_approve_contract", { p_version: id, p_reviewed_by: text("reviewedBy", 200) || null });
    if (what !== "check" && what !== "uncheck") return null;
    return supabase.rpc("admin_check_contract_party", {
      p_kind: kind, p_subject: id, p_checked: what === "check", p_note: text("note", 300) || null,
      p_name: text("company", 200) || null, p_cvr: text("cvr", 20).replace(/\s/g, "") || null,
    });
  };
  const result = await call();
  if (!result) return back({ error: "generic" });
  if (result.error) {
    const { code, hint } = result.error;
    console.error("admin contract failed", what, code, hint);
    return back({ error: hint === "open_questions" || hint === "company" ? hint : code === "23514" ? "length" : "generic" });
  }
  if (what === "check") {
    const { data } = await supabase.rpc("admin_contracts");
    const open = (data as { versions: { kind: string; status: string }[] } | null)?.versions.some((v) => v.kind === kind && v.status === "approved");
    if (open) after(() => sendReadyToSign(kind, id).catch(logMail));
  }
  return back({ done: what });
}
