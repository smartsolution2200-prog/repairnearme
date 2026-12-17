/**
 * Parts order steps, shared by the admin workflow, the tracker and tests.
 * The database (admin_update_parts_order) enforces the same rules.
 *
 * Modtaget -> Betalt/reserveret -> Bestilt hos leverandør -> Modtaget fra
 * leverandør -> Pakket -> Sendt (shipping) / Klar til afhentning (pickup) ->
 * Leveret/Afhentet (completed). Annulleret (cancelled) until the parts leave.
 */

export type Delivery = "pickup" | "shipping";

/** The steps a customer sees on the tracker, in order ("sent" is shipped or ready). */
export function trackerSteps(delivery: Delivery): string[] {
  return ["awaiting_payment", "paid", "ordered", "supplier_received", "packed", delivery === "shipping" ? "shipped" : "ready", "completed"];
}

/** Where the order is on the tracker (index into trackerSteps); -1 when cancelled. */
export function trackerIndex(status: string, delivery: Delivery): number {
  if (status === "cancelled") return -1;
  return trackerSteps(delivery).indexOf(status);
}

/** The admin's next steps, the main one first. */
export function nextOrderSteps(status: string, delivery: Delivery): string[] {
  switch (status) {
    case "awaiting_payment": return ["cancelled"];
    case "paid": return ["ordered", "packed", "cancelled"];
    case "ordered": return ["supplier_received", "cancelled"];
    case "supplier_received": return ["packed", "cancelled"];
    case "packed": return [delivery === "shipping" ? "shipped" : "ready", "cancelled"];
    case "ready": return ["completed", "cancelled"];
    case "shipped": return ["completed"];
    default: return [];
  }
}

/** Steps at which the reserved MobilePay money is taken (the parts leave the shop). */
export function capturesAt(status: string, delivery: Delivery): boolean {
  return status === "shipped" || (status === "completed" && delivery === "pickup");
}

/** A carrier's tracking link for a tracking number ({tracking} in the template). */
export function trackingLink(template: string | null | undefined, tracking: string | null | undefined): string | null {
  if (!template || !tracking) return null;
  return template.replace("{tracking}", encodeURIComponent(tracking.replace(/\s+/g, "")));
}

/** A tracking number as the database accepts it. */
export const TRACKING_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{2,59}$/;
