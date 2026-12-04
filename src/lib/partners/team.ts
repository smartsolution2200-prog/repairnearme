/**
 * Pure rules for the partner team page (no Next or Supabase imports), so they
 * can be unit tested. The database enforces the same rules again.
 */

export const INVITE_ROLES = ["manager", "technician"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
export const MEMBER_ROLES = ["owner", "manager", "technician"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type InviteErrors = { email?: "required" | "emailInvalid"; role?: "required" };

/** Reads and checks the invite form: a lower-case email and a non-owner role. */
export function readInvite(get: (k: string) => unknown): {
  email: string;
  role: InviteRole | null;
  errors: InviteErrors;
} {
  const email = String(get("email") ?? "").trim().toLowerCase();
  const rawRole = String(get("role") ?? "");
  const role = (INVITE_ROLES as readonly string[]).includes(rawRole) ? (rawRole as InviteRole) : null;
  const errors: InviteErrors = {};
  if (!email) errors.email = "required";
  else if (email.length > 254 || !EMAIL.test(email)) errors.email = "emailInvalid";
  if (!role) errors.role = "required";
  return { email, role, errors };
}

export function readMemberRole(v: unknown): MemberRole | null {
  const s = String(v ?? "");
  return (MEMBER_ROLES as readonly string[]).includes(s) ? (s as MemberRole) : null;
}

type Member = { member_id: string; role: MemberRole; active: boolean };

/**
 * Whether a change would leave the partner without an active owner. The
 * database refuses such a change too; this lets the page explain it.
 */
export function leavesNoOwner(
  team: Member[],
  memberId: string,
  change: { role?: MemberRole; active?: boolean },
): boolean {
  const target = team.find((m) => m.member_id === memberId);
  if (!target || target.role !== "owner" || !target.active) return false;
  const staysOwner = (change.role ?? target.role) === "owner" && (change.active ?? target.active);
  if (staysOwner) return false;
  return !team.some((m) => m.member_id !== memberId && m.role === "owner" && m.active);
}
