"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import { type ServicesState, saveServices } from "@/lib/partners/services-actions";
import { oreToInput, parsePastedPrices } from "@/lib/partners/services";

type Item = { slug: string; name: string };
type Group = Item & { subs: Item[] };
type Props = {
  partnerId: string;
  canEdit: boolean;
  groups: Group[];
  brands: Item[];
  /** Saved state: offered categories, price text per category, chosen brands. */
  offered: string[];
  prices: Record<string, string>;
  chosenBrands: string[];
};

const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";

export default function ServicesForm(props: Props) {
  const { partnerId, canEdit, groups, brands } = props;
  const categories = groups.flatMap((g) => g.subs);
  const t = useTranslations("Partners.services");
  const locale = useLocale();
  const [state, action] = useActionState(saveServices, { status: "idle" } as ServicesState);
  const ref = useRef<HTMLFormElement>(null);
  const offered = state.offered ?? props.offered;
  const prices = state.prices ?? props.prices;
  const chosen = state.brands ?? props.chosenBrands;
  const errors = state.errors ?? {};

  useEffect(() => {
    if (state.status === "idle") return;
    const form = ref.current;
    const bad = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) bad.focus();
    else form?.querySelector<HTMLElement>('[role="alert"], [role="status"]')?.scrollIntoView({ block: "nearest" });
  }, [state]);

  // Remount the fields after each save so they show what was sent.
  const key = JSON.stringify([offered, prices, chosen]);

  // Paste a price list: fills the price fields and ticks the repairs. Nothing
  // is saved until the partner presses Save.
  const pasteId = useId();
  const [paste, setPaste] = useState("");
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const fillFromPaste = () => {
    const form = ref.current;
    if (!form) return;
    const result = parsePastedPrices(paste, categories);
    const slugs = Object.keys(result.prices);
    for (const slug of slugs) {
      const price = form.elements.namedItem(`price-${slug}`);
      const offer = form.elements.namedItem(`offer-${slug}`);
      if (price instanceof HTMLInputElement) price.value = oreToInput(result.prices[slug], locale);
      if (offer instanceof HTMLInputElement) offer.checked = true;
    }
    setPasteNote(
      slugs.length
        ? t("paste.filled", { repairs: slugs.length, lines: result.used, skipped: result.skipped.length })
        : t("paste.nothing"),
    );
  };

  return (
    <form ref={ref} action={action} noValidate className="flex flex-col gap-6">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="partnerId" value={partnerId} />
      {state.status === "saved" ? <FormMessage tone="success">{t("saved")}</FormMessage> : null}
      {state.status === "error" ? <FormMessage tone="error">{t(`errors.${state.error ?? "generic"}`)}</FormMessage> : null}

      {canEdit ? (
        <details className={CARD}>
          <summary className="min-h-11 cursor-pointer content-center text-lg font-semibold">{t("paste.heading")}</summary>
          <p className="text-sm text-muted">{t("paste.intro")}</p>
          <label htmlFor={pasteId} className="text-sm font-semibold">
            {t("paste.label")}
          </label>
          <textarea
            id={pasteId}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            rows={6}
            maxLength={100000}
            placeholder={t("paste.placeholder")}
            className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground"
          />
          <button
            type="button"
            onClick={fillFromPaste}
            disabled={!paste.trim()}
            className="min-h-11 self-start rounded-lg border border-primary px-4 font-semibold text-primary disabled:opacity-50"
          >
            {t("paste.fill")}
          </button>
          <p role="status" className="text-sm">
            {pasteNote}
          </p>
        </details>
      ) : null}

      <fieldset key={`s-${key}`} disabled={!canEdit} className={CARD}>
        <legend className="px-1 text-lg font-semibold">{t("repairsHeading")}</legend>
        <p className="text-sm text-muted">{t("repairsIntro")}</p>
        {groups.map((g) => {
          const chosenHere = g.subs.filter((c) => offered.includes(c.slug)).length;
          const open = chosenHere > 0 || g.subs.some((c) => errors[c.slug]);
          return (
        <details key={g.slug} open={open} className="rounded-xl border border-border px-4">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">
            {g.name}{chosenHere ? <span className="badge-success ml-2">{t("chosenCount", { n: chosenHere })}</span> : null}
          </summary>
        <ul className="flex flex-col gap-4 py-3">
          {g.subs.map((c) => {
            const err = errors[c.slug] ? `price-${c.slug}-error` : undefined;
            return (
              <li key={c.slug} className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
                <label className="inline-flex min-h-11 items-center gap-3 font-semibold">
                  <input
                    type="checkbox"
                    name={`offer-${c.slug}`}
                    defaultChecked={offered.includes(c.slug)}
                    className="h-5 w-5 accent-[var(--primary)]"
                  />
                  {c.name}
                </label>
                <div className="flex flex-col gap-1 sm:w-48">
                  <label htmlFor={`price-${c.slug}`} className="text-sm text-muted">
                    {t("priceLabel", { name: c.name })}
                  </label>
                  <input
                    id={`price-${c.slug}`}
                    name={`price-${c.slug}`}
                    inputMode="decimal"
                    maxLength={20}
                    placeholder={t("pricePlaceholder")}
                    defaultValue={prices[c.slug] ?? ""}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err}
                    className="min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger"
                  />
                  {err ? <p id={err} className="text-sm text-danger">{t("priceInvalid")}</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
        </details>
          );
        })}
        <p className="text-sm text-muted">{t("priceNote")}</p>
      </fieldset>

      <fieldset key={`b-${key}`} disabled={!canEdit} className={CARD}>
        <legend className="px-1 text-lg font-semibold">{t("brandsHeading")}</legend>
        <p className="text-sm text-muted">{t("brandsIntro")}</p>
        <div className="grid gap-1 sm:grid-cols-2">
          {brands.map((b) => (
            <label key={b.slug} className="inline-flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                name={`brand-${b.slug}`}
                defaultChecked={chosen.includes(b.slug)}
                className="h-5 w-5 accent-[var(--primary)]"
              />
              {b.name}
            </label>
          ))}
        </div>
      </fieldset>

      {canEdit ? <SubmitButton pendingLabel={t("saving")}>{t("save")}</SubmitButton> : null}
    </form>
  );
}
