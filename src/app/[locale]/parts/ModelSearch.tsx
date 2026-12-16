"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation";

type Item = { id: string; name: string };
export type ModelGroup = { id: string; name: string; items: Item[] };

/**
 * Dark side panel: every series of the chosen brand as a group that folds
 * open and shut, with its models as radio-style links and a filter box on top.
 * While the box has text, all groups open and only matching models show.
 */
export function ModelSearch({ groups, open, current, placeholder, empty, expand, collapse }: {
  groups: ModelGroup[]; open: string | null; current: string; placeholder: string; empty: string; expand: string; collapse: string;
}) {
  const [q, setQ] = useState("");
  const [opened, setOpened] = useState<Set<string>>(() => new Set(open ? [open] : groups.slice(0, 1).map((g) => g.id)));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (name: string) => words.every((w) => name.toLowerCase().includes(w));
  const shown = groups
    .map((g) => ({ ...g, items: words.length && !match(g.name) ? g.items.filter((i) => match(i.name)) : g.items }))
    .filter((g) => !words.length || g.items.length);
  const toggle = (id: string) => setOpened((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <div className="overflow-hidden rounded-[1.25rem] bg-[#0c1c20] text-white">
      <label className="mx-3 mt-2 flex items-center gap-2 border-b border-white/70 px-1 py-2">
        <span className="sr-only">{placeholder}</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder}
          className="min-h-9 w-full bg-transparent text-base font-semibold text-white placeholder:text-white focus:outline-none" />
        <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m20 20-4.5-4.5" /></svg>
      </label>
      <div className="parts-scroll max-h-[34rem] overflow-y-auto px-3 pb-4 pt-2">
        {shown.map((g) => {
          const isOpen = words.length > 0 || opened.has(g.id);
          return (
            <section key={g.id} className="py-1">
              <button type="button" onClick={() => toggle(g.id)} aria-expanded={isOpen} aria-label={`${isOpen ? collapse : expand}: ${g.name}`}
                className="flex min-h-10 w-full items-center justify-between rounded-lg px-1 text-left text-[0.95rem] text-white/90 hover:text-white">
                {g.name}
                <span aria-hidden className="text-xl font-bold leading-none">{isOpen ? "−" : "+"}</span>
              </button>
              {isOpen ? (
                <ul>
                  {g.items.map((i) => {
                    const on = i.id === current;
                    return (
                      <li key={i.id}>
                        <Link href={{ pathname: "/parts", query: { cat: i.id } }} aria-current={on ? "page" : undefined}
                          className="flex min-h-8 items-center gap-2.5 rounded-md px-1 text-[0.95rem] text-white transition-colors hover:bg-white/10">
                          <span aria-hidden className={`h-[1.05rem] w-[1.05rem] shrink-0 rounded-full ${on ? "bg-[#3fd15c]" : "bg-white"}`} />
                          <span className={on ? "font-semibold" : ""}>{i.name}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })}
        {shown.length ? null : <p className="px-1 py-2 text-sm text-white/80">{empty}</p>}
      </div>
    </div>
  );
}
