"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * For shop owners and staff: a banner on every page when their shop has new
 * booking requests, with a short sound and a browser notice when one arrives.
 * Checks at once, on every job change (Realtime) and every 30 seconds as a
 * fallback. Row Level Security limits the rows to the user's own shops.
 */
export default function ShopAlert() {
  const t = useTranslations("ShopAlert");
  const [count, setCount] = useState(0);
  const [shop, setShop] = useState<string | null>(null);
  const last = useRef<number | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let stopped = false;
    let shops: string[] | null = null;
    const beep = () => {
      try {
        const ctx = new AudioContext();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.15, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
        o.connect(g).connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.6);
      } catch {
        // sound is optional
      }
    };
    const check = async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user || stopped) return;
      if (shops === null) {
        const { data } = await supabase.from("partner_employees").select("partner_id").eq("user_id", auth.user.id).eq("active", true);
        shops = (data ?? []).map((r) => r.partner_id as string);
      }
      if (!shops.length) return;
      const { data, count: n } = await supabase.from("repair_jobs")
        .select("partner_id", { count: "exact" }).in("partner_id", shops).eq("status", "requested").limit(1);
      if (stopped || n === null) return;
      setCount(n);
      setShop((data?.[0]?.partner_id as string | undefined) ?? shops[0]);
      if (last.current !== null && n > last.current) {
        beep();
        try {
          if (Notification.permission === "granted") new Notification(t("notice"), { body: t("banner", { count: n }) });
        } catch {
          // browser notices are optional
        }
      }
      last.current = n;
    };
    void check();
    const timer = setInterval(() => void check(), 30000);
    const channel = supabase.channel("shop-alert").on("postgres_changes", { event: "*", schema: "public", table: "repair_jobs" }, () => void check());
    void supabase.realtime.setAuth().finally(() => {
      if (!stopped) channel.subscribe();
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [t]);

  if (!count || !shop) return null;
  const canAsk = typeof Notification !== "undefined" && Notification.permission === "default";
  return (
    <div role="status" className="border-b border-primary bg-primary px-4 py-3 text-primary-foreground print:hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3">
        <p className="font-semibold">{t("banner", { count })}</p>
        <div className="flex flex-wrap gap-2">
          {canAsk ? (
            <button type="button" onClick={() => void Notification.requestPermission()}
              className="inline-flex min-h-11 items-center rounded-full border border-primary-foreground px-4 font-semibold">
              {t("enable")}
            </button>
          ) : null}
          <Link href={{ pathname: "/partner/jobs", query: { id: shop } }}
            className="inline-flex min-h-11 items-center rounded-full bg-background px-4 font-semibold text-foreground">
            {t("open")}
          </Link>
        </div>
      </div>
    </div>
  );
}
