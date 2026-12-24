import "server-only";
import { getTranslations } from "next-intl/server";
import { sendEmail } from "@/lib/notify/email";
import { adminEmails } from "@/lib/parts/mail";
import { siteBaseUrl } from "@/lib/site";
import { createServiceClient } from "@/lib/supabase/service";
import { type Signature, contractFileName, signedPdf } from "./load";
import type { ContractKind } from "./text";

const SOURCE = { shop: "partners", technician: "technician_applications", kiosk: "collection_points" } as const;

async function partyEmail(db: NonNullable<ReturnType<typeof createServiceClient>>, kind: ContractKind, subject: string): Promise<string | null> {
  const { data, error } = await db.from(SOURCE[kind]).select("email").eq("id", subject).maybeSingle();
  if (error) console.error("contract mail address", error.code);
  return (data?.email as string | null | undefined) ?? null;
}

const pageUrl = (kind: ContractKind, locale: string) => `${siteBaseUrl()}/${locale}${kind === "kiosk" ? "/kiosk" : "/account/contracts"}`;

/** Both sides get the signed contract as a PDF. */
export async function sendSignedContract(s: Signature): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const pdf = { filename: contractFileName(s.kind, s.version), content: await signedPdf(s), contentType: "application/pdf" };
  const to = await partyEmail(db, s.kind, s.subject_id);
  if (to) {
    const t = await getTranslations({ locale: s.locale, namespace: "Contracts.mail" });
    const r = await sendEmail(to, t("signedSubject"), t("signedBody", { name: s.signer_name, url: pageUrl(s.kind, s.locale) }), undefined, [pdf]);
    if (r.status === "failed") console.error("contract mail party", r.error);
  }
  const ta = await getTranslations({ locale: "da", namespace: "Contracts.mail" });
  for (const admin of await adminEmails(db)) {
    const r = await sendEmail(admin, ta("adminSubject", { party: s.party_name }),
      ta("adminBody", { party: s.party_name, name: s.signer_name, url: `${siteBaseUrl()}/da/admin/contracts` }), undefined, [pdf]);
    if (r.status === "failed") console.error("contract mail admin", r.error);
  }
}

/** After the ID or CVR check, when the contract is open for signing. */
export async function sendReadyToSign(kind: ContractKind, subject: string): Promise<void> {
  const db = createServiceClient();
  const to = db ? await partyEmail(db, kind, subject) : null;
  if (!to) return;
  const [da, en] = await Promise.all((["da", "en"] as const).map((locale) => getTranslations({ locale, namespace: "Contracts.mail" })));
  const r = await sendEmail(to, da("readySubject"), `${da("readyBody", { url: pageUrl(kind, "da") })}\n\n---\n\n${en("readyBody", { url: pageUrl(kind, "en") })}`);
  if (r.status === "failed") console.error("contract ready mail", r.error);
}
