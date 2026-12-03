/**
 * Role model shared by the server guards. Pure functions only (no Supabase,
 * no Next imports), so the rules can be tested on their own.
 *
 * Platform roles live in public.user_roles; partner roles in
 * public.partner_employees. The database (RLS) is the real gatekeeper;
 * these rules decide which areas of the site a user is shown.
 */

export const PLATFORM_ROLES = ["customer", "driver", "admin"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PARTNER_ROLES = ["owner", "manager", "technician"] as const;
export type PartnerRole = (typeof PARTNER_ROLES)[number];

export const PARTNER_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "suspended",
] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export type PartnerMembership = {
  partnerId: string;
  displayName: string;
  status: PartnerStatus;
  role: PartnerRole;
};

export type Access = {
  platformRoles: PlatformRole[];
  partners: PartnerMembership[];
};

/** The site areas a user can be shown. */
export type Area = "customer" | "partner" | "admin";

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/** Keeps only known platform role codes, without duplicates. */
export function parsePlatformRoles(rows: unknown): PlatformRole[] {
  if (!Array.isArray(rows)) return [];
  const roles = new Set<PlatformRole>();
  for (const row of rows) {
    const code = (row as { role_code?: unknown } | null)?.role_code;
    if (isOneOf(PLATFORM_ROLES, code)) roles.add(code);
  }
  return [...roles];
}

/**
 * Turns partner_employees rows (with the embedded partner) into memberships.
 * Rows with an unknown role or status, or without a readable partner, are
 * dropped, so bad data never grants access.
 */
export function parsePartnerMemberships(rows: unknown): PartnerMembership[] {
  if (!Array.isArray(rows)) return [];
  const out: PartnerMembership[] = [];
  for (const row of rows) {
    const r = row as { role?: unknown; partner?: unknown } | null;
    // Supabase returns a to-one embed as an object (older versions: array).
    const p = (Array.isArray(r?.partner) ? r?.partner[0] : r?.partner) as
      | { id?: unknown; display_name?: unknown; status?: unknown }
      | null
      | undefined;
    if (!r || !p || !isOneOf(PARTNER_ROLES, r.role)) continue;
    if (typeof p.id !== "string" || typeof p.display_name !== "string") continue;
    if (!isOneOf(PARTNER_STATUSES, p.status)) continue;
    out.push({
      partnerId: p.id,
      displayName: p.display_name,
      status: p.status,
      role: r.role,
    });
  }
  return out.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** Whether a signed-in user with this access may open an area. */
export function canAccess(access: Access, area: Area): boolean {
  switch (area) {
    // Every signed-in user has their own customer account page.
    case "customer":
      return true;
    // Any active member of a partner, whatever its approval status. The
    // partner area shows the status; approved-only features check it again.
    case "partner":
      return access.partners.length > 0;
    case "admin":
      return access.platformRoles.includes("admin");
  }
}
