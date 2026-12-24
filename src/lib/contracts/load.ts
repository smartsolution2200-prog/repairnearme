import "server-only";
import { io } from "next/cache";
import { getTranslations } from "next-intl/server";
import { SITE } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { contractPdf } from "./pdf";
import { type ContractKind, type ContractState, contractBlocks } from "./text";

/** The company behind RepairNearMe needs no contract with itself. */
export const isOwnCompany = (s: { kind: string; cvr: string | null }) => s.kind === "shop" && s.cvr === SITE.company.cvr;

/** The signed-in user's contracts as a shop owner or technician; null when they could not be read. */
export async function loadMyContracts(): Promise<ContractState[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_contracts");
  if (error) {
    console.error("my contracts load failed", error.code);
    return null;
  }
  return ((data ?? []) as ContractState[]).filter((s) => !isOwnCompany(s));
}

/** The kiosk's contract; null when it could not be read. */
export async function loadKioskContract(keyHash: string): Promise<ContractState | null> {
  await io();
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("kiosk_contract", { p_key_hash: keyHash });
  if (error) console.error("kiosk contract load failed", error.code);
  return (data as ContractState | null) ?? null;
}

export type Signature = {
  id: string; kind: ContractKind; version: number; subject_id: string; party_name: string; party_cvr: string | null; party_address: string | null;
  signer_name: string; locale: "da" | "en"; body: string; body_sha256: string; checked_at: string; signed_at: string;
};

export const contractFileName = (kind: string, version: number) => `repairnearme-${kind}-v${version}.pdf`;

const when = (iso: string, locale: "da" | "en") =>
  new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "long", timeStyle: "medium", timeZone: "Europe/Copenhagen" }).format(new Date(iso));

/** The signed copy: always built from the stored text and signature, so both sides get the same. */
export async function signedPdf(s: Signature): Promise<Uint8Array> {
  const t = await getTranslations({ locale: s.locale, namespace: "Contracts.pdf" });
  const c = SITE.company;
  return contractPdf(contractBlocks(s.body), {
    heading: t("signedHeading"),
    lines: [
      t("company", { name: c.name, cvr: c.cvr }),
      t("party", { name: [s.party_name, s.party_cvr ? `CVR ${s.party_cvr}` : "", s.party_address].filter(Boolean).join(", ") }),
      t("signedBy", { name: s.signer_name }),
      t("signedAt", { date: when(s.signed_at, s.locale) }),
      t("checked", { date: when(s.checked_at, s.locale) }),
      t("how"),
      t("checksum", { sum: s.body_sha256 }),
    ],
  }, t("footer", { version: s.version, id: s.id }));
}

/** A copy that is not signed, for reading or sending to an adviser. */
export async function unsignedPdf(body: string, version: number, locale: "da" | "en"): Promise<Uint8Array> {
  const t = await getTranslations({ locale, namespace: "Contracts.pdf" });
  return contractPdf(contractBlocks(body), { heading: t("unsignedHeading"), lines: [t("unsigned")] }, t("footerUnsigned", { version }));
}
