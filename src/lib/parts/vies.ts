import "server-only";
import { SITE } from "@/lib/site";
import { type EuCountry, cleanVatNumber, vatPrefix } from "./eu";

// The EU's VIES service confirms that a VAT number is registered for trade
// within the EU. Reverse charge is only allowed on its "valid" answer; when it
// says invalid or cannot be reached, the order is refused (never guessed).

const VIES_URL = "https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number";

export type VatCheck =
  | { state: "valid"; vatNo: string; name: string | null; ref: string | null }
  | { state: "invalid" | "unavailable"; vatNo: string | null };

export async function checkVatNumber(country: EuCountry, raw: string): Promise<VatCheck> {
  const number = cleanVatNumber(raw, country);
  if (!number) return { state: "invalid", vatNo: null };
  const vatNo = `${vatPrefix(country)}${number}`;
  try {
    const res = await fetch(VIES_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      // The shop's own Danish VAT number as requester: VIES then gives a reference for the check.
      body: JSON.stringify({ countryCode: vatPrefix(country), vatNumber: number, requesterMemberStateCode: "DK", requesterNumber: SITE.company.cvr }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return { state: "unavailable", vatNo };
    const body = (await res.json()) as { valid?: unknown; name?: unknown; requestIdentifier?: unknown; actionSucceed?: unknown };
    if (body.actionSucceed === false || typeof body.valid !== "boolean") return { state: "unavailable", vatNo };
    if (!body.valid) return { state: "invalid", vatNo };
    const text = (v: unknown) => (typeof v === "string" && v.trim() && v.trim() !== "---" ? v.trim() : null);
    return { state: "valid", vatNo, name: text(body.name), ref: text(body.requestIdentifier) };
  } catch {
    return { state: "unavailable", vatNo };
  }
}
