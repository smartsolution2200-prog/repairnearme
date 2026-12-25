"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

type Tone = "green" | "red" | "blue" | "amber";
type Href = "/bookings" | "/booking" | "/tasks" | "/admin/tasks" | "/partner/tasks";
export type Toast = { id: string; tone: Tone; title: string; body: string; href: Href; query?: Record<string, string> };
/** A notice kept for the header bell, with when it arrived and if it was read. */
export type Notice = Toast & { at: number; read: boolean };
export const NOTICES_EVENT = "rnm-notices";
export type NoticesDetail = { uid: string | null; notices: Notice[] };

const inboxKey = (uid: string) => `rnm-notices:${uid}`;
function loadInbox(uid: string): Notice[] {
  try {
    return JSON.parse(localStorage.getItem(inboxKey(uid)) ?? "[]") as Notice[];
  } catch {
    return [];
  }
}
/** Saves the inbox and tells the header bell. */
export function saveInbox(uid: string | null, notices: Notice[]) {
  if (uid) {
    try {
      localStorage.setItem(inboxKey(uid), JSON.stringify(notices.slice(0, 30)));
    } catch {
      // storage is optional
    }
  }
  window.dispatchEvent(new CustomEvent<NoticesDetail>(NOTICES_EVENT, { detail: { uid, notices: notices.slice(0, 30) } }));
}

const TONE: Record<Tone, string> = {
  green: "border-l-success bg-success-soft",
  red: "border-l-danger bg-danger-soft",
  blue: "border-l-secondary bg-secondary-soft",
  amber: "border-l-warning bg-warning-soft",
};
const DOT: Record<Tone, string> = { green: "bg-success", red: "bg-danger", blue: "bg-secondary", amber: "bg-warning" };

const JOB_TONE: Record<string, Tone> = {
  accepted: "green", repair_completed: "green", ready_for_collection: "green", completed: "green",
  rejected: "red", cancelled: "red",
};

type Snap = Record<string, string>;

/** What this user had seen at the last check in this browser, so changes made while they were away give a notice. */
const seenKey = (uid: string) => `rnm-seen:${uid}`;
function loadSeen(uid: string): Snap | null {
  try {
    return JSON.parse(localStorage.getItem(seenKey(uid)) ?? "null") as Snap | null;
  } catch {
    return null;
  }
}
function saveSeen(uid: string, seen: Snap) {
  try {
    localStorage.setItem(seenKey(uid), JSON.stringify(seen));
  } catch {
    // storage is optional
  }
}

/**
 * Coloured pop-up notices for what happens while the user is on the site:
 * booking status changes and new offers (customer), requests waiting for
 * approval (admin), new requests and offer answers (shops). Built only from
 * rows the user may read (RLS); checks every 20 seconds and on booking
 * changes. What was seen is kept per user in the browser, so changes made
 * while they were away show on the next visit. The very first check in a
 * browser sets the baseline and only reminds an admin of waiting requests.
 */
export default function LiveToasts() {
  const t = useTranslations("Toasts");
  const ts = useTranslations("Jobs.status");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const snap = useRef<{ uid: string; seen: Snap } | null>(null);

  const push = useCallback((list: Toast[]) => {
    if (!list.length) return;
    // Notices stay until the user closes them; the newest 5 are kept.
    setToasts((cur) => [...cur.filter((c) => !list.some((x) => x.id === c.id)), ...list].slice(-5));
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let stopped = false;
    let roles: { uid: string; admin: boolean; shops: string[] } | null = null;

    const check = async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (stopped) return;
      if (!uid) {
        saveInbox(null, []);
        return;
      }
      if (roles?.uid !== uid) {
        const [r, e] = await Promise.all([
          supabase.from("user_roles").select("role_code").eq("user_id", uid),
          supabase.from("partner_employees").select("partner_id").eq("user_id", uid).eq("active", true),
        ]);
        if (r.error || e.error) return;
        roles = {
          uid,
          admin: (r.data ?? []).some((x) => x.role_code === "admin"),
          shops: (e.data ?? []).map((x) => x.partner_id as string),
        };
      }
      const now: Snap = {};
      const out: Toast[] = [];
      const seen = snap.current?.uid === uid ? snap.current.seen : loadSeen(uid);
      const first = seen === null;
      const prev = seen ?? {};

      // Customer: own bookings and own repair requests.
      const [jobs, tasks] = await Promise.all([
        supabase.from("repair_jobs").select("id, reference, status").eq("customer_id", uid).order("status_changed_at", { ascending: false }).limit(30),
        supabase.from("repair_tasks").select("id, device_model, status").eq("customer_id", uid).order("created_at", { ascending: false }).limit(20),
      ]);
      // A failed read must not look like "nothing there": try again at the next check.
      if (jobs.error || tasks.error) return;
      for (const j of jobs.data ?? []) {
        now[`job:${j.id}`] = j.status as string;
        const was = prev[`job:${j.id}`];
        if (!first && was && was !== j.status) {
          out.push({ id: `job:${j.id}:${j.status}`, tone: JOB_TONE[j.status as string] ?? "blue",
            title: t("jobTitle", { ref: j.reference as string }), body: ts(j.status as string), href: "/booking", query: { id: j.id as string } });
        }
      }
      const myTasks = (tasks.data ?? []) as { id: string; device_model: string; status: string }[];
      for (const x of myTasks) {
        now[`task:${x.id}`] = x.status;
        const was = prev[`task:${x.id}`];
        if (!first && was && was !== x.status && ["open", "rejected", "assigned"].includes(x.status)) {
          out.push({ id: `task:${x.id}:${x.status}`, tone: x.status === "rejected" ? "red" : "green",
            title: x.device_model, body: t(`task.${x.status}`), href: "/tasks" });
        }
      }
      if (myTasks.length) {
        const { data: offers, error } = await supabase.from("repair_task_offers").select("id, task_id").in("task_id", myTasks.map((x) => x.id)).eq("status", "pending");
        if (error) return;
        for (const o of offers ?? []) {
          now[`offer:${o.id}`] = "1";
          if (!first && !prev[`offer:${o.id}`]) {
            const task = myTasks.find((x) => x.id === o.task_id);
            out.push({ id: `offer:${o.id}`, tone: "blue", title: t("newOfferTitle"), body: task?.device_model ?? "", href: "/tasks" });
          }
        }
      }

      // Admin: requests waiting for approval.
      if (roles.admin) {
        const { data: waiting, error } = await supabase.from("repair_tasks").select("id, device_model").eq("status", "pending_review").limit(50);
        if (error) return;
        const list = waiting ?? [];
        for (const w of list) now[`review:${w.id}`] = "1";
        const fresh = list.filter((w) => !prev[`review:${w.id}`]);
        if (first && list.length) {
          out.push({ id: `reviews:${list.map((w) => w.id as string).sort().join(",")}`, tone: "amber", title: t("reviewWaitingTitle", { count: list.length }), body: t("reviewWaitingBody"), href: "/admin/tasks" });
        } else {
          for (const w of fresh) out.push({ id: `review:${w.id}`, tone: "amber", title: t("reviewNewTitle"), body: w.device_model as string, href: "/admin/tasks" });
        }
      }

      // Shops: new open requests, and answers to their offers.
      if (roles.shops.length) {
        const shop = roles.shops[0];
        const [open, mine] = await Promise.all([
          supabase.from("repair_tasks").select("id, device_model").eq("status", "open").neq("customer_id", uid).order("created_at", { ascending: false }).limit(30),
          supabase.from("repair_task_offers").select("id, status, task_id").in("partner_id", roles.shops).order("id", { ascending: false }).limit(30),
        ]);
        if (open.error || mine.error) return;
        for (const o of open.data ?? []) {
          now[`open:${o.id}`] = "1";
          if (!first && !prev[`open:${o.id}`]) {
            out.push({ id: `open:${o.id}`, tone: "blue", title: t("shopNewTitle"), body: o.device_model as string, href: "/partner/tasks", query: { id: shop } });
          }
        }
        for (const o of mine.data ?? []) {
          now[`mine:${o.id}`] = o.status as string;
          const was = prev[`mine:${o.id}`];
          if (!first && was === "pending" && (o.status === "accepted" || o.status === "declined")) {
            out.push({ id: `mine:${o.id}:${o.status}`, tone: o.status === "accepted" ? "green" : "red",
              title: t(o.status === "accepted" ? "offerAcceptedTitle" : "offerDeclinedTitle"), body: t("offerAnswerBody"),
              href: "/partner/tasks", query: { id: shop } });
          }
        }
      }

      if (stopped) return;
      snap.current = { uid, seen: now };
      saveSeen(uid, now);
      const inbox = loadInbox(uid);
      const fresh = out.filter((x) => !inbox.some((n) => n.id === x.id));
      saveInbox(uid, [...fresh.map((x) => ({ ...x, at: Date.now(), read: false })), ...inbox]);
      push(fresh);
    };

    void check();
    const timer = setInterval(() => void check(), 20000);
    const channel = supabase.channel("live-toasts").on("postgres_changes", { event: "*", schema: "public", table: "repair_jobs" }, () => void check());
    void supabase.realtime.setAuth().finally(() => {
      if (!stopped) channel.subscribe();
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [t, ts, push]);

  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-24 right-4 z-50 sm:bottom-4 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 print:hidden">
      {toasts.map((x) => (
        <div key={x.id} role="status" className={`pointer-events-auto rounded-card border border-border border-l-4 p-4 shadow-lg ${TONE[x.tone]}`}>
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[x.tone]}`} />
            <div className="min-w-0 flex-1 text-foreground">
              <p className="font-semibold">{x.title}</p>
              {x.body ? <p className="break-words text-sm">{x.body}</p> : null}
              <Link href={x.query ? { pathname: x.href, query: x.query } : x.href} className="link text-sm">{t("open")}</Link>
            </div>
            <button type="button" onClick={() => setToasts((cur) => cur.filter((c) => c.id !== x.id))}
              aria-label={t("close")} className="-m-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg hover:bg-black/5">
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
