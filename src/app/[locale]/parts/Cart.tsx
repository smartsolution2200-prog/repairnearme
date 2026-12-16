"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { CART_DONE_COOKIE, CART_EVENT, CART_KEY, type CartLine, MAX_QTY, encodeCart, readCart, writeCart } from "@/lib/parts/cart";

// The cart lives in localStorage; these read it through useSyncExternalStore
// so the server render (empty cart) and the browser agree.

function subscribe(onChange: () => void) {
  window.addEventListener(CART_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CART_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const snapshot = () => {
  try {
    return window.localStorage.getItem(CART_KEY) ?? "";
  } catch {
    return "";
  }
};
const useCartRaw = () => useSyncExternalStore(subscribe, snapshot, () => "");

/** Cart icon with the number of parts in it, linking to the cart page. */
export function CartLink({ label }: { label: string }) {
  const raw = useCartRaw();
  useCartDone();
  const lines = raw ? readCart() : [];
  const count = lines.reduce((n, l) => n + l.qty, 0);
  return (
    <Link href={{ pathname: "/parts/order", query: { cart: encodeCart(lines) } }} aria-label={`${label}: ${count}`}
      className="relative inline-flex min-h-11 items-center gap-2 rounded-full bg-[#0c1c20] px-4 font-semibold text-white transition-colors hover:bg-[#1d3aa8]">
      <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" /><circle cx="10" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" />
      </svg>
      <span className="hidden sm:inline">{label}</span>
      <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-bold ${count ? "bg-[#3fd15c] text-[#0c1c20]" : "bg-white/20"}`}>{count}</span>
    </Link>
  );
}

/**
 * Small cart box on a product card. Before adding: a − n + stepper and
 * "Læg i kurv". Once the part is in the cart the box turns green and shows
 * how many are in it, with − and + to change that (− at 1 takes it out).
 */
export function AddToCart({ id, max, labels }: {
  id: string; max: number; labels: { add: string; inCart: string; qty: string; less: string; more: string };
}) {
  const raw = useCartRaw();
  const limit = Math.max(1, Math.min(MAX_QTY, max));
  const [pick, setPick] = useState(1);
  const lines = raw ? readCart() : [];
  const have = lines.find((l) => l.id === id)?.qty ?? 0;
  const set = (n: number) => writeCart(n > 0
    ? (have ? lines.map((l) => (l.id === id ? { id, qty: Math.min(limit, n) } : l)) : [...lines, { id, qty: Math.min(limit, n) }])
    : lines.filter((l) => l.id !== id));
  const step = "grid h-9 w-9 shrink-0 place-items-center rounded-md text-lg font-bold leading-none transition-colors disabled:opacity-40";

  if (have) {
    return (
      <div className="flex items-center gap-1 rounded-lg bg-[#15803d] p-0.5 text-white" role="group" aria-label={labels.inCart.replace("{count}", String(have))}>
        <button type="button" onClick={() => set(have - 1)} aria-label={labels.less} className={`${step} hover:bg-white/15`}>−</button>
        <span className="flex-1 text-center text-sm font-semibold" aria-live="polite">✓ {labels.inCart.replace("{count}", String(have))}</span>
        <button type="button" onClick={() => set(have + 1)} disabled={have >= limit} aria-label={labels.more} className={`${step} hover:bg-white/15`}>+</button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex items-center rounded-lg border border-border" role="group" aria-label={labels.qty}>
        <button type="button" onClick={() => setPick(Math.max(1, pick - 1))} disabled={pick <= 1} aria-label={labels.less} className={`${step} hover:bg-card`}>−</button>
        <span className="w-6 text-center text-sm font-semibold" aria-live="polite">{pick}</span>
        <button type="button" onClick={() => setPick(Math.min(limit, pick + 1))} disabled={pick >= limit} aria-label={labels.more} className={`${step} hover:bg-card`}>+</button>
      </div>
      <button type="button" onClick={() => set(pick)}
        className="min-h-10 flex-1 rounded-lg bg-primary px-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover">
        {labels.add}
      </button>
    </div>
  );
}

/** One cart line on the cart page: change the quantity or remove the part. */
export function CartLineEdit({ id, qty, max, lines, labels }: {
  id: string; qty: number; max: number; lines: CartLine[]; labels: { qty: string; remove: string };
}) {
  const router = useRouter();
  const limit = Math.max(1, Math.min(MAX_QTY, max));
  const go = (next: CartLine[]) => {
    writeCart(next);
    router.replace({ pathname: "/parts/order", query: { cart: encodeCart(next) } }, { scroll: false });
  };
  return (
    <div className="flex items-center gap-2">
      <label className="sr-only" htmlFor={`line-${id}`}>{labels.qty}</label>
      <select id={`line-${id}`} value={Math.min(qty, limit)} onChange={(e) => go(lines.map((l) => (l.id === id ? { id, qty: Number(e.target.value) } : l)))}
        className="min-h-10 rounded-lg border border-border bg-background px-2 text-sm">
        {Array.from({ length: limit }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <button type="button" onClick={() => go(lines.filter((l) => l.id !== id))} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-card">
        {labels.remove}
      </button>
    </div>
  );
}


/** After an order from the cart the server sets a cookie: empty the cart once. */
function useCartDone() {
  useEffect(() => {
    if (document.cookie.split("; ").some((c) => c.startsWith(`${CART_DONE_COOKIE}=`))) {
      document.cookie = `${CART_DONE_COOKIE}=; path=/; max-age=0; samesite=lax`;
      writeCart([]);
    }
  }, []);
}

/** For pages without the cart button (the order page). */
export function CartDone() {
  useCartDone();
  return null;
}
