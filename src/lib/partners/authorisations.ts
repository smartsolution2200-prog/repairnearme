/** Danish authorisations some repairs need. Same list as the database check. */
export const AUTHORISATIONS = ["el", "vvs", "kloak", "koel"] as const;
export type Authorisation = (typeof AUTHORISATIONS)[number];
export type AuthorisationRow = { partner_id: string; kind: Authorisation; number: string; status: "pending" | "approved" | "rejected" };
export const AUTHORISATION_BADGE = { pending: "badge-warning", approved: "badge-success", rejected: "badge-neutral" } as const;
