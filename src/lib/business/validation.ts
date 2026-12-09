/** Business customer accounts: input checks shared by the pages and server actions. */
export type CompanyInput = { name: string; cvr: string; street: string; postcode: string; city: string; invoiceEmail: string };
export type CompanyField = keyof CompanyInput;
export type CompanyError = "required" | "tooLong" | "tooShort" | "cvrInvalid" | "postcodeInvalid" | "emailInvalid" | "cvrTaken";

export const BUSINESS_ROLES = ["owner", "admin", "employee"] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];
/** Roles a person can be invited as; owners are only ever the person who registered the company. */
export const INVITE_ROLES = ["admin", "employee"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max + 1);

export function readCompany(get: (k: string) => unknown): CompanyInput {
  return {
    name: text(get("name"), 200),
    cvr: text(get("cvr"), 20).replace(/[\s-]/g, ""),
    street: text(get("street"), 200),
    postcode: text(get("postcode"), 10).replace(/\s/g, ""),
    city: text(get("city"), 100),
    invoiceEmail: text(get("invoiceEmail"), 254).toLowerCase(),
  };
}

/** Same rules as the database (private.business_fields). */
export function validateCompany(c: CompanyInput): Partial<Record<CompanyField, CompanyError>> {
  const e: Partial<Record<CompanyField, CompanyError>> = {};
  const len = (f: "name" | "street" | "city", max: number) => {
    if (!c[f]) e[f] = "required";
    else if (c[f].length < 2) e[f] = "tooShort";
    else if (c[f].length > max) e[f] = "tooLong";
  };
  len("name", 200);
  if (!c.cvr) e.cvr = "required";
  else if (!/^\d{8}$/.test(c.cvr)) e.cvr = "cvrInvalid";
  len("street", 200);
  if (!c.postcode) e.postcode = "required";
  else if (!/^\d{4}$/.test(c.postcode)) e.postcode = "postcodeInvalid";
  len("city", 100);
  if (!c.invoiceEmail) e.invoiceEmail = "required";
  else if (c.invoiceEmail.length > 254 || !EMAIL.test(c.invoiceEmail)) e.invoiceEmail = "emailInvalid";
  return e;
}

export function isInviteEmail(v: string) {
  return v.length <= 254 && EMAIL.test(v);
}

export type Company = CompanyInput & { id: string; role: BusinessRole };

/** The signed-in user's active company memberships, from business_employees joined to business_accounts. */
export function toCompanies(rows: Record<string, unknown>[]): Company[] {
  const out: Company[] = [];
  for (const r of rows) {
    const b = (Array.isArray(r.business) ? r.business[0] : r.business) as Record<string, unknown> | null;
    if (!b || !BUSINESS_ROLES.includes(r.role as BusinessRole)) continue;
    out.push({
      id: String(r.business_id),
      role: r.role as BusinessRole,
      name: String(b.name ?? ""),
      cvr: String(b.cvr ?? ""),
      street: String(b.street ?? ""),
      postcode: String(b.postcode ?? ""),
      city: String(b.city ?? ""),
      invoiceEmail: String(b.invoice_email ?? ""),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export const MEMBERSHIP_SELECT = "business_id, role, business:business_accounts(name, cvr, street, postcode, city, invoice_email)";

/** A company device, as the device register shows it. */
export type CompanyDevice = {
  id: string;
  businessId: string;
  label: string;
  brand: string | null;
  deviceModel: string | null;
  serialNumber: string | null;
  assignedTo: string | null;
  notes: string | null;
  active: boolean;
};
export type DeviceInput = { label: string; brand: string; deviceModel: string; serialNumber: string; assignedTo: string; notes: string };
export type DeviceField = keyof DeviceInput;

export const DEVICE_SELECT = "id, business_id, label, device_model, serial_number, assigned_to, notes, active, brand:brands(slug)";

export function readDevice(get: (k: string) => unknown): DeviceInput {
  return {
    label: text(get("label"), 100),
    brand: text(get("brand"), 60),
    deviceModel: text(get("deviceModel"), 100),
    serialNumber: text(get("serialNumber"), 64).replace(/\s/g, ""),
    assignedTo: text(get("assignedTo"), 200),
    notes: String(get("notes") ?? "").trim().slice(0, 501),
  };
}

/** Same limits as the database (save_business_device). Returns the first bad field, if any. */
export function deviceProblem(d: DeviceInput): DeviceField | null {
  if (!d.label || d.label.length > 100) return "label";
  if (d.deviceModel.length > 100) return "deviceModel";
  if (d.serialNumber.length > 64) return "serialNumber";
  if (d.assignedTo.length > 200) return "assignedTo";
  if (d.notes.length > 500) return "notes";
  return null;
}

export function toDevice(r: Record<string, unknown>): CompanyDevice {
  const b = (Array.isArray(r.brand) ? r.brand[0] : r.brand) as { slug?: string } | null;
  return {
    id: String(r.id),
    businessId: String(r.business_id),
    label: String(r.label ?? ""),
    brand: b?.slug ?? null,
    deviceModel: (r.device_model as string | null) ?? null,
    serialNumber: (r.serial_number as string | null) ?? null,
    assignedTo: (r.assigned_to as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    active: r.active !== false,
  };
}
