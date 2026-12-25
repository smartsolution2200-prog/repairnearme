"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export type TradeGroup = { slug: string; name: string; subs: { slug: string; name: string }[] };

/** Tick boxes for the repairs a new professional does, one group per main category. */
export default function TradePicker({ groups, chosen }: { groups: TradeGroup[]; chosen: string[] }) {
  const t = useTranslations("Partners.apply.trades");
  const [on, setOn] = useState(() => new Set(chosen));
  const set = (slugs: string[], add: boolean) =>
    setOn((prev) => {
      const next = new Set(prev);
      for (const s of slugs) if (add) next.add(s); else next.delete(s);
      return next;
    });
  return (
    <div className="flex flex-col gap-2">
      {groups.map((g) => {
        const slugs = g.subs.map((s) => s.slug);
        const n = slugs.filter((s) => on.has(s)).length;
        return (
          <details key={g.slug} className="rounded-xl border border-border px-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">
              {g.name}{n ? <span className="badge-success ml-2">{t("count", { n })}</span> : null}
            </summary>
            <div className="pb-3">
              <button type="button" onClick={() => set(slugs, n < slugs.length)} className="link min-h-11 text-sm">
                {n < slugs.length ? t("all") : t("none")}
              </button>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {g.subs.map((s) => (
                  <label key={s.slug} className="inline-flex min-h-11 items-center gap-3">
                    <input type="checkbox" name="trades" value={s.slug} checked={on.has(s.slug)} onChange={(e) => set([s.slug], e.target.checked)}
                      className="h-5 w-5 accent-[var(--primary)]" />
                    {s.name}
                  </label>
                ))}
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}
