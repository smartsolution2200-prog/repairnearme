"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation";

type Item = { id: string; name: string; children: number };

/** Dark side panel: the models (or series) of the chosen brand, with a filter box. */
export function ModelSearch({ title, items, current, label, placeholder, empty }: {
  title: string; items: Item[]; current: string; label: string; placeholder: string; empty: string;
}) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((i) => words.every((w) => i.name.toLowerCase().includes(w)));
  return (
    <div className="overflow-hidden rounded-2xl bg-[#0b1530] text-white">
      <label className="flex items-center gap-2 border-b border-white/15 px-4 py-3">
        <span className="sr-only">{label}</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder}
          className="min-h-9 w-full bg-transparent text-sm font-semibold text-white placeholder:text-white/70 focus:outline-none" />
        <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
      </label>
      <p className="px-4 pt-3 text-sm font-semibold text-white/80">{title}</p>
      <ul className="max-h-[28rem] overflow-y-auto px-2 pb-3 pt-1">
        {shown.map((i) => (
          <li key={i.id}>
            <Link href={{ pathname: "/parts", query: { cat: i.id } }} aria-current={i.id === current ? "page" : undefined}
              className={`flex min-h-9 items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-white/10 ${i.id === current ? "font-semibold text-white" : "text-white/90"}`}>
              <span aria-hidden className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${i.id === current ? "border-[#4ade80] bg-[#4ade80]" : "border-white/80 bg-white"}`} />
              {i.name}
            </Link>
          </li>
        ))}
        {shown.length ? null : <li className="px-2 py-2 text-sm text-white/70">{empty}</li>}
      </ul>
    </div>
  );
}
