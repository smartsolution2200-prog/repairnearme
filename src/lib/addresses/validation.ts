/** Saved customer addresses: input checks shared by the page and its server actions. */
export type AddressInput = { label: string; street: string; postcode: string; city: string; isDefault: boolean };
export type AddressField = "label" | "street" | "postcode" | "city";
export type AddressError = "required" | "tooLong" | "postcodeInvalid";

export type SavedAddress = {
  id: string;
  label: string | null;
  street: string;
  postcode: string;
  city: string;
  isDefault: boolean;
};

const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max + 1);

export function readAddress(get: (k: string) => unknown): AddressInput {
  return {
    label: text(get("label"), 60),
    street: text(get("street"), 200),
    postcode: text(get("postcode"), 10).replace(/\s/g, ""),
    city: text(get("city"), 100),
    isDefault: get("isDefault") === "on" || get("isDefault") === "1",
  };
}

/** Danish addresses: 4-digit postcode, same limits as the booking form and the database. */
export function validateAddress(a: AddressInput): Partial<Record<AddressField, AddressError>> {
  const e: Partial<Record<AddressField, AddressError>> = {};
  if (a.label.length > 60) e.label = "tooLong";
  if (!a.street) e.street = "required";
  else if (a.street.length > 200) e.street = "tooLong";
  if (!a.postcode) e.postcode = "required";
  else if (!/^\d{4}$/.test(a.postcode)) e.postcode = "postcodeInvalid";
  if (!a.city) e.city = "required";
  else if (a.city.length > 100) e.city = "tooLong";
  return e;
}

/** One line for lists and pickers, e.g. "Home: Nørrebrogade 1, 2200 København N". */
export function addressLine(a: Pick<SavedAddress, "label" | "street" | "postcode" | "city">): string {
  const line = `${a.street}, ${a.postcode} ${a.city}`;
  return a.label ? `${a.label}: ${line}` : line;
}

export function toSavedAddress(r: Record<string, unknown>): SavedAddress {
  return {
    id: String(r.id),
    label: (r.label as string | null) ?? null,
    street: String(r.street),
    postcode: String(r.postcode),
    city: String(r.city),
    isDefault: r.is_default === true,
  };
}
