import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { KioskStage } from "./codes";

export type JobKiosk = {
  job_id: string; stage: KioskStage; code: string | null; due_at: string | null;
  dropped_at: string | null; collected_at: string | null; returned_at: string | null; handed_at: string | null;
  name: string; street: string; postcode: string; city: string; phone: string | null; hours_note: string | null;
};

/** The kiosk part of these bookings. The database returns only the caller's own code. */
export async function loadJobKiosks(jobIds: string[]): Promise<Map<string, JobKiosk>> {
  if (!jobIds.length) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("job_kiosks", { p_job_ids: jobIds });
  if (error) console.error("job kiosks load failed", error.code);
  return new Map(((data ?? []) as JobKiosk[]).map((k) => [k.job_id, k]));
}

export type KioskChoice = { id: string; name: string; street: string; postcode: string; city: string; hours_note: string | null };

/** The kiosks a shop collects from (open to everyone). */
export async function loadShopKiosks(partnerId: string): Promise<KioskChoice[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kiosks_for_partner", { p_partner_id: partnerId });
  if (error) console.error("kiosks load failed", error.code);
  return (data ?? []) as KioskChoice[];
}
