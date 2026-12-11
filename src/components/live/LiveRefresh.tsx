"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export type LiveSource = {
  table: "repair_jobs" | "repair_job_messages" | "repair_job_quotes" | "repair_job_payments" | "support_tickets" | "support_ticket_messages";
  /** A Realtime filter such as "id=eq.<uuid>"; leave out for every row the user may read. */
  filter?: string;
};

/**
 * Reloads the page's server data when one of the sources changes. Supabase
 * Realtime applies Row Level Security, so only changes the user may read
 * arrive; the payload is ignored and the page is re-read from the server.
 * Announces the update to screen readers.
 */
export default function LiveRefresh({ sources, label }: { sources: LiveSource[]; label: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = JSON.stringify(sources);

  useEffect(() => {
    const list = JSON.parse(key) as LiveSource[];
    if (!list.length) return;
    const supabase = createClient();
    const channel = supabase.channel(`live:${key}`);
    for (const s of list) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: s.table, ...(s.filter ? { filter: s.filter } : {}) },
        () => {
          if (timer.current) clearTimeout(timer.current);
          // Several rows often change together (a status and its history); reload once.
          timer.current = setTimeout(() => {
            router.refresh();
            setNote(label);
            setTimeout(() => setNote(""), 4000);
          }, 400);
        },
      );
    }
    // Join with the signed-in user's token, so Row Level Security lets their changes through.
    let stopped = false;
    void supabase.realtime.setAuth().finally(() => {
      if (!stopped) channel.subscribe();
    });
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [key, label, router]);

  return (
    <p role="status" aria-live="polite" className="sr-only">
      {note}
    </p>
  );
}
