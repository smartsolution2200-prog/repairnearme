"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Link, useRouter } from "@/i18n/navigation";
import { type CartLine, MAX_QTY, encodeCart, writeCart } from "@/lib/parts/cart";
import { placePartsOrder } from "@/lib/parts/actions";

export type CoLine = { id: string; name: string; sku: string | null; image: string | null; qty: number; max: number; unitIncl: number; unitEx: number };
export type CoAddress = { id: string; label: string; street: string; postcode: string; city: string };
export type CoPrefill = { name: string; email: string; phone: string; company: string; cvr: string; street: string; postcode: string; city: string };
export type CoCarrier = { code: string; name: string; dkOre: number | null; euOre: number | null; freeFromOre: number | null };
export type CoShop = { pickup: boolean; shipping: boolean; seller: string; eu: boolean; euPrivate: boolean; carriers: CoCarrier[] };
export type CoCountry = { code: string; name: string };
export type CoLabels = Record<
  | "home" | "cart" | "checkout" | "billing" | "name" | "company" | "cvr" | "cvrHelp" | "street" | "postcode" | "city" | "phone" | "email"
  | "sameAddress" | "shipTo" | "useSaved" | "useNew" | "pickSaved" | "deliveryMethod" | "pickup" | "pickupInfo" | "shipping" | "shippingInfo"
  | "free" | "payMethod" | "mobilepay" | "mobilepayInfo" | "card" | "cardInfo" | "yourCart" | "each" | "less" | "more" | "remove"
  | "subtotalEx" | "delivery" | "vat" | "total" | "pay" | "paying" | "payNote" | "empty" | "continue" | "tradeNote"
  | "country" | "vatNo" | "vatHelp" | "euNote" | "reverseCharge" | "shippingEu" | "freeOver" | "freeLeft" | "freeReached"
  | "buyerType" | "buyerPrivate" | "buyerCompany" | "euPrivateNote",
  string>;

function kr(ore: number, locale: string) {
  const whole = ore % 100 === 0;
  return new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", { style: "currency", currency: "DKK", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(ore / 100);
}

const card = "surface flex flex-col gap-4 rounded-2xl p-5 sm:p-6";
const h2 = "font-display text-lg font-semibold";
const lab = "flex flex-col gap-1 text-sm font-semibold";

function PayButton({ label, busy }: { label: string; busy: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="btn-primary min-h-12 w-full text-base disabled:opacity-70">
      {pending ? <><span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> {busy}</> : label}
    </button>
  );
}

/** A choice shown as a card with a radio button (delivery and payment method). */
function Choice({ name, value, checked, onChange, title, price, children }: {
  name: string; value: string; checked: boolean; onChange: () => void; title: string; price?: string; children?: React.ReactNode;
}) {
  return (
    <label className={`flex cursor-pointer flex-col gap-1 rounded-xl border-2 p-4 transition-colors ${checked ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"}`}>
      <span className="flex items-center gap-3">
        <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="h-4 w-4 accent-[var(--primary)]" />
        <span className="flex-1 font-semibold">{title}</span>
        {price ? <span className="font-semibold">{price}</span> : null}
      </span>
      {checked && children ? <span className="pl-7 text-sm text-muted">{children}</span> : null}
    </label>
  );
}

export function CheckoutForm({ locale, lines, single, trade, shop, prefill, saved, countries, labels: l }: {
  locale: string; lines: CoLine[]; single: boolean; trade: boolean; shop: CoShop; prefill: CoPrefill; saved: CoAddress[]; countries: CoCountry[]; labels: CoLabels;
}) {
  const router = useRouter();
  // "pickup" or a carrier code.
  const [choice, setChoice] = useState<string>(shop.pickup ? "pickup" : (shop.carriers[0]?.code ?? "pickup"));
  const [method, setMethod] = useState<"wallet" | "card">("wallet");
  const [same, setSame] = useState(true);
  const [useSaved, setUseSaved] = useState(saved.length > 0);
  const [savedId, setSavedId] = useState(saved[0]?.id ?? "");
  const [country, setCountry] = useState("DK");
  const [company, setCompany] = useState(false);
  // Another EU country: sent by the carrier only. A company there gets reverse
  // charge (no Danish VAT); a private customer pays Danish VAT.
  const abroad = country !== "DK";
  const chooseType = shop.eu && shop.euPrivate && !trade;
  const rc = abroad && (chooseType ? company : shop.eu);
  // Carriers with a price for the destination (Denmark, or another EU country).
  const options = shop.carriers.filter((c) => (abroad ? c.euOre !== null : c.dkOre !== null));
  const picked = options.find((c) => c.code === choice) ?? (abroad || !shop.pickup ? options[0] : undefined);
  const how: "pickup" | "shipping" = picked ? "shipping" : "pickup";
  const ship = abroad ? undefined : saved.find((a) => a.id === savedId);
  const postcodePattern = abroad ? "[A-Za-z0-9][A-Za-z0-9 \-]{1,9}" : "[0-9]{4}";

  const cart: CartLine[] = lines.map((x) => ({ id: x.id, qty: x.qty }));
  const change = (next: CartLine[]) => {
    if (single) {
      const one = next[0];
      router.replace(one ? { pathname: "/parts/order", query: { product: one.id, qty: String(one.qty) } } : "/parts", { scroll: false });
      return;
    }
    writeCart(next);
    router.replace({ pathname: "/parts/order", query: { cart: encodeCart(next) } }, { scroll: false });
  };

  // Shown here only; the database prices the order again.
  const subIncl = lines.reduce((n, x) => n + x.unitIncl * x.qty, 0);
  const subEx = lines.reduce((n, x) => n + x.unitEx * x.qty, 0);
  // Free shipping once the goods incl. VAT reach the carrier's limit (set on /admin/parts).
  const freeFrom = picked?.freeFromOre ?? null;
  const freeShip = freeFrom !== null && subIncl >= freeFrom;
  const shipPrice = picked ? ((abroad ? picked.euOre : picked.dkOre) ?? 0) : 0;
  const shipCharged = how === "shipping" && !freeShip ? shipPrice : 0;
  // VAT share taken from the parts' own prices (the database sets them), so no rate is hardcoded here.
  const shipEx = rc ? shipCharged : subIncl ? Math.round((shipCharged * subEx) / subIncl) : shipCharged;
  const total = rc ? subEx + shipCharged : subIncl + shipCharged;
  const vat = rc ? 0 : total - (subEx + shipEx);
  const freeLeft = freeFrom !== null && !freeShip ? freeFrom - subIncl : 0;

  if (!lines.length) {
    return (
      <div className="flex flex-col gap-4">
        <p className="surface rounded-2xl p-6 text-muted">{l.empty}</p>
        <Link href="/parts" className="btn-outline w-fit">{l.continue}</Link>
      </div>
    );
  }

  return (
    <form action={placePartsOrder} className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="items" value={encodeCart(cart)} />
      <input type="hidden" name="sameAddress" value={same ? "1" : "0"} />

      <div className="flex min-w-0 flex-col gap-5">
        <section className={card} aria-labelledby="co-billing">
          <h2 id="co-billing" className={h2}>1. {l.billing}</h2>
          {trade && !rc ? <p className="alert-info text-sm">{l.tradeNote}</p> : null}
          {rc ? <p className="alert-info text-sm">{l.euNote}</p> : abroad ? <p className="alert-info text-sm">{l.euPrivateNote}</p> : null}
          <input type="hidden" name="buyerType" value={rc ? "company" : "private"} />
          <div className="grid gap-4 sm:grid-cols-2">
            {countries.length > 1 ? (
              <label className={`${lab} sm:col-span-2`}>{l.country}
                <select name="country" value={country} onChange={(e) => { setCountry(e.target.value); setMethod(e.target.value === "DK" ? "wallet" : "card"); }} autoComplete="country" className="field">
                  {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </label>
            ) : null}
            {abroad && chooseType ? (
              <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm sm:col-span-2">
                <legend className="mb-1 font-semibold">{l.buyerType}</legend>
                <label className="flex min-h-9 items-center gap-2"><input type="radio" checked={!company} onChange={() => setCompany(false)} className="h-4 w-4 accent-[var(--primary)]" />{l.buyerPrivate}</label>
                <label className="flex min-h-9 items-center gap-2"><input type="radio" checked={company} onChange={() => setCompany(true)} className="h-4 w-4 accent-[var(--primary)]" />{l.buyerCompany}</label>
              </fieldset>
            ) : null}
            <label className={`${lab} sm:col-span-2`}>{l.name}<input name="name" required maxLength={120} autoComplete="name" defaultValue={prefill.name} className="field" /></label>
            {rc ? (
              <>
                <label className={lab}>{l.company}<input name="company" required maxLength={160} autoComplete="organization" defaultValue={prefill.company} className="field" /></label>
                <label className={lab}>{l.vatNo}<input name="vatNo" required maxLength={30} aria-describedby="co-vat-help" className="field" />
                  <span id="co-vat-help" className="text-xs font-normal text-muted">{l.vatHelp}</span></label>
              </>
            ) : trade ? (
              <>
                <label className={lab}>{l.company}<input name="company" required maxLength={160} autoComplete="organization" defaultValue={prefill.company} className="field" /></label>
                <label className={lab}>{l.cvr}<input name="cvr" required pattern="(DK)?[0-9 ]{8,11}" inputMode="numeric" defaultValue={prefill.cvr} aria-describedby="co-cvr-help" className="field" />
                  <span id="co-cvr-help" className="text-xs font-normal text-muted">{l.cvrHelp}</span></label>
              </>
            ) : null}
            <label className={`${lab} sm:col-span-2`}>{l.street}<input name="billAddress" required maxLength={200} autoComplete="street-address" defaultValue={prefill.street} className="field" /></label>
            <label className={lab}>{l.postcode}<input key={abroad ? "eu" : "dk"} name="billPostcode" required pattern={postcodePattern} inputMode={abroad ? "text" : "numeric"} autoComplete="postal-code" defaultValue={abroad ? "" : prefill.postcode} className="field" /></label>
            <label className={lab}>{l.city}<input name="billCity" required maxLength={100} autoComplete="address-level2" defaultValue={prefill.city} className="field" /></label>
            <label className={lab}>{l.phone}<input name="phone" required minLength={6} maxLength={30} type="tel" autoComplete="tel" defaultValue={prefill.phone} className="field" /></label>
            <label className={lab}>{l.email}<input name="email" required type="email" maxLength={200} autoComplete="email" defaultValue={prefill.email} className="field" /></label>
          </div>
          {shop.shipping ? (
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
              {l.sameAddress}
            </label>
          ) : null}
        </section>

        <section className={card} aria-labelledby="co-delivery">
          <h2 id="co-delivery" className={h2}>2. {l.deliveryMethod}</h2>
          <div className="flex flex-col gap-3">
            <input type="hidden" name="delivery" value={how} />
            <input type="hidden" name="carrier" value={picked?.code ?? ""} />
            {shop.pickup && !abroad ? (
              <Choice name="deliveryChoice" value="pickup" checked={how === "pickup"} onChange={() => setChoice("pickup")} title={l.pickup} price={l.free}>
                {l.pickupInfo}
              </Choice>
            ) : null}
            {options.map((c) => {
              const price = (abroad ? c.euOre : c.dkOre) ?? 0;
              const free = c.freeFromOre !== null && subIncl >= c.freeFromOre;
              return (
                <Choice key={c.code} name="deliveryChoice" value={c.code} checked={picked?.code === c.code} onChange={() => setChoice(c.code)} title={c.name}
                  price={free || price === 0 ? l.free : kr(price, locale)}>
                  {rc ? l.shippingEu : l.shippingInfo}
                  {c.freeFromOre !== null ? <><br />{l.freeOver.replace("{amount}", kr(c.freeFromOre, locale))}</> : null}
                </Choice>
              );
            })}
          </div>
          {how === "shipping" && !same ? (
            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <p className="font-semibold">{l.shipTo}</p>
              {saved.length && !abroad ? (
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2"><input type="radio" checked={useSaved} onChange={() => setUseSaved(true)} className="accent-[var(--primary)]" />{l.useSaved}</label>
                  <label className="flex items-center gap-2"><input type="radio" checked={!useSaved} onChange={() => setUseSaved(false)} className="accent-[var(--primary)]" />{l.useNew}</label>
                </div>
              ) : null}
              {useSaved && ship ? (
                <>
                  <label className={lab}>{l.pickSaved}
                    <select value={savedId} onChange={(e) => setSavedId(e.target.value)} className="field">
                      {saved.map((a) => <option key={a.id} value={a.id}>{a.label ? `${a.label}: ` : ""}{a.street}, {a.postcode} {a.city}</option>)}
                    </select>
                  </label>
                  <input type="hidden" name="address" value={ship.street} />
                  <input type="hidden" name="postcode" value={ship.postcode} />
                  <input type="hidden" name="city" value={ship.city} />
                </>
              ) : (
                <div className="grid gap-4 sm:grid-cols-[1fr_8rem_1fr]">
                  <label className={lab}>{l.street}<input name="address" required maxLength={200} autoComplete="shipping street-address" className="field" /></label>
                  <label className={lab}>{l.postcode}<input key={abroad ? "eu" : "dk"} name="postcode" required pattern={postcodePattern} inputMode={abroad ? "text" : "numeric"} autoComplete="shipping postal-code" className="field" /></label>
                  <label className={lab}>{l.city}<input name="city" required maxLength={100} autoComplete="shipping address-level2" className="field" /></label>
                </div>
              )}
            </div>
          ) : null}
        </section>

        <section className={card} aria-labelledby="co-pay">
          <h2 id="co-pay" className={h2}>3. {l.payMethod}</h2>
          <div className="flex flex-col gap-3">
            <Choice name="method" value="wallet" checked={method === "wallet"} onChange={() => setMethod("wallet")} title={l.mobilepay}>{l.mobilepayInfo}</Choice>
            <Choice name="method" value="card" checked={method === "card"} onChange={() => setMethod("card")} title={l.card}>{l.cardInfo}</Choice>
          </div>
        </section>
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-24" aria-labelledby="co-cart">
        <section className={card}>
          <h2 id="co-cart" className={h2}>{l.yourCart}</h2>
          <ul className="flex flex-col divide-y divide-border">
            {lines.map((x) => {
              const limit = Math.max(1, Math.min(MAX_QTY, x.max));
              const set = (n: number) => change(n > 0 ? cart.map((c) => (c.id === x.id ? { id: x.id, qty: Math.min(limit, n) } : c)) : cart.filter((c) => c.id !== x.id));
              const step = "grid h-8 w-8 place-items-center rounded-md font-bold hover:bg-card disabled:opacity-40";
              return (
                <li key={x.id} className="flex gap-3 py-3">
                  {x.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={x.image} alt="" className="h-16 w-16 shrink-0 rounded-lg bg-white object-contain" />
                  ) : <div aria-hidden className="h-16 w-16 shrink-0 rounded-lg bg-card" />}
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-start gap-2">
                      <p className="line-clamp-2 flex-1 text-sm font-semibold leading-snug">{x.name}</p>
                      <button type="button" onClick={() => set(0)} aria-label={`${l.remove}: ${x.name}`} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-lg text-muted hover:bg-card hover:text-danger">×</button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center rounded-lg border border-border" role="group" aria-label={x.name}>
                        <button type="button" onClick={() => set(x.qty - 1)} aria-label={l.less} className={step}>−</button>
                        <span className="w-7 text-center text-sm font-semibold" aria-live="polite">{x.qty}</span>
                        <button type="button" onClick={() => set(x.qty + 1)} disabled={x.qty >= limit} aria-label={l.more} className={step}>+</button>
                      </div>
                      <span className="text-sm font-bold">{kr((trade || rc ? x.unitEx : x.unitIncl) * x.qty, locale)}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <dl className="flex flex-col gap-1.5 border-t border-border pt-4 text-sm">
            <div className="flex justify-between"><dt>{l.subtotalEx}</dt><dd>{kr(subEx, locale)}</dd></div>
            <div className="flex justify-between"><dt>{l.delivery}</dt><dd>{shipCharged ? kr(shipEx, locale) : l.free}</dd></div>
            {how === "shipping" && freeFrom !== null ? (
              <p className={`text-xs ${freeShip ? "font-semibold text-[#15803d]" : "text-muted"}`}>
                {freeShip ? l.freeReached : l.freeLeft.replace("{amount}", kr(freeLeft, locale))}
              </p>
            ) : null}
            <div className="flex justify-between"><dt>{rc ? l.reverseCharge : l.vat}</dt><dd>{kr(vat, locale)}</dd></div>
            <div className="flex justify-between border-t border-border pt-2 text-lg font-bold"><dt>{l.total}</dt><dd>{kr(total, locale)}</dd></div>
          </dl>
          <PayButton label={`${l.pay} ${kr(total, locale)}`} busy={l.paying} />
          <p className="text-xs text-muted">{l.payNote}</p>
        </section>
      </aside>
    </form>
  );
}
