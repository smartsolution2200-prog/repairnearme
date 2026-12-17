"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Parts search box that updates the results while you type (after a short
 * pause), keeping the category and part-type filters. It is still a normal
 * GET form, so Enter and the button work without JavaScript.
 */
export function InstantSearch({ id, defaultValue, placeholder, label, button, hidden, className }: {
  id: string; defaultValue: string; placeholder: string; label: string; button: string;
  hidden?: Record<string, string>; className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(defaultValue);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(defaultValue.trim());

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const go = (q: string) => {
    const next = q.trim();
    if (next === last.current) return;
    if (next.length === 1) return; // One letter finds too much to be useful.
    last.current = next;
    const sp = new URLSearchParams(params.toString());
    if (next) sp.set("q", next.slice(0, 100)); else sp.delete("q");
    sp.delete("page");
    start(() => router.replace(`${pathname}${sp.size ? `?${sp}` : ""}`, { scroll: false }));
  };

  return (
    <form method="get" role="search" className={`flex max-w-2xl gap-2 ${className ?? ""}`}
      onSubmit={(e) => { e.preventDefault(); if (timer.current) clearTimeout(timer.current); last.current = "\u0000"; go(value); }}>
      {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input id={id} name="q" type="search" value={value} placeholder={placeholder} autoComplete="off" maxLength={100}
        aria-busy={pending || undefined}
        onChange={(e) => {
          const v = e.target.value;
          setValue(v);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => go(v), 300);
        }}
        className="field flex-1" />
      <button type="submit" className="btn-primary">{button}</button>
      <span aria-hidden className={`self-center text-sm text-muted transition-opacity ${pending ? "opacity-100" : "opacity-0"}`}>…</span>
    </form>
  );
}
