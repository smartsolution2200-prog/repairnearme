/**
 * EU countries for reverse-charge orders (companies in another EU country).
 * Pure module so it can be unit tested. Denmark is the shop's own country.
 */

/** ISO codes of the other EU member states (the database has the same list). */
export const EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"] as const;

export type EuCountry = (typeof EU_COUNTRIES)[number];

export const isEuCountry = (c: string): c is EuCountry => (EU_COUNTRIES as readonly string[]).includes(c);

/** VAT prefix used by VIES: the ISO code, except Greece (EL). */
export const vatPrefix = (c: EuCountry) => (c === "GR" ? "EL" : c);

/**
 * The VAT number without spaces, dots or the country prefix, as VIES wants it.
 * "de 123.456.789" -> "123456789". Null when nothing usable is left.
 */
export function cleanVatNumber(raw: string, country: EuCountry): string | null {
  let v = raw.toUpperCase().replace(/[^0-9A-Z+*]/g, "");
  const prefix = vatPrefix(country);
  if (v.startsWith(prefix)) v = v.slice(prefix.length);
  else if (v.startsWith(country)) v = v.slice(country.length);
  return /^[0-9A-Z+*]{2,14}$/.test(v) ? v : null;
}

/** Postcode check: Danish ones are four digits; other countries keep their own format. */
export const postcodeOk = (postcode: string, country: string) =>
  country === "DK" ? /^[0-9]{4}$/.test(postcode) : /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/.test(postcode);
