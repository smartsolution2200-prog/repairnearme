/** Help and problem reports ("cases"). Mirrors the checks in the support_tickets migration. */
export const CASE_TOPICS = ["booking", "quality", "price", "shop", "account", "other"] as const;
export type CaseTopic = (typeof CASE_TOPICS)[number];

export const CASE_STATUSES = ["open", "in_progress", "resolved"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export type CaseRow = {
  id: number;
  created_by: string | null;
  opener_kind: "customer" | "partner";
  job_id: string | null;
  topic: CaseTopic;
  status: CaseStatus;
  created_at: string;
  updated_at: string;
  job: { reference: string } | { reference: string }[] | null;
  partner: { display_name: string } | { display_name: string }[] | null;
};

export type CaseMessage = {
  id: number;
  sender_kind: "customer" | "partner" | "admin";
  body: string;
  created_at: string;
};

export const CASE_SELECT =
  "id, created_by, opener_kind, job_id, topic, status, created_at, updated_at, job:repair_jobs(reference), partner:partners(display_name)";

export const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/** Case number shown to people, e.g. "S-000042". */
export const caseNumber = (id: number) => `S-${String(id).padStart(6, "0")}`;

/** Tailwind classes for the status badge (text plus border, readable in both themes). */
export const CASE_BADGE: Record<CaseStatus, string> = {
  open: "border-danger text-danger",
  in_progress: "border-primary text-primary",
  resolved: "border-border text-muted",
};
