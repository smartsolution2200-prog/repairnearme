"use client";

import { useActionState } from "react";
import { PendingButton } from "@/components/site/PendingButton";
import { type PartAdminState, savePartPrice, savePartTitle, setPartHidden } from "@/lib/parts/product-actions";

export type PartAdminLabels = Record<
  "bar" | "hide" | "show" | "hidden" | "manual" | "edit" | "price" | "trade" | "tradeHelp" | "save" | "auto" | "working" | "bad" | "failed" | "belowCost" | "rename" | "nameLabel" | "saveName" | "resetName" | "renamed" | "badName", string>;

const IDLE: PartAdminState = { status: "idle" };

/**
 * Admin only: hide/show one part and set its price by hand. The page renders
 * it for admins; the database checks the role again on every change.
 */
export default function PartAdminBar({ id, name, locale, hidden, price, trade, info, low, labels, title, original }: {
  id: string; name: string; locale: string; hidden: boolean;
  /** Own name ("" = MobileSentrix's name) and "Original name: ..." text. */
  title: string; original: string;
  /** Field values in kr ("" = automatic). */
  price: string; trade: string;
  /** "Automatic price ..., our cost ..." */
  info: string; low: boolean; labels: PartAdminLabels;
}) {
  const [hideState, hideAction] = useActionState(setPartHidden, IDLE);
  const [priceState, priceAction] = useActionState(savePartPrice, IDLE);
  const [titleState, titleAction] = useActionState(savePartTitle, IDLE);
  const manual = price !== "" || trade !== "";
  const error = priceState.status === "bad" ? labels.bad : titleState.status === "bad" ? labels.badName
    : [priceState, hideState, titleState].some((x) => x.status === "failed") ? labels.failed : null;
  const ids = <><input type="hidden" name="id" value={id} /><input type="hidden" name="locale" value={locale} /></>;
  return (
    <div role="group" aria-label={`${labels.bar}: ${name}`} className="flex flex-col gap-2 border-t border-dashed border-border pt-2 text-xs">
      {hidden || manual || low || title ? (
        <p className="flex flex-wrap gap-1.5">
          {hidden ? <span className="badge-neutral">{labels.hidden}</span> : null}
          {manual ? <span className="badge-neutral">{labels.manual}</span> : null}
          {title ? <span className="badge-neutral">{labels.renamed}</span> : null}
          {low ? <span className="font-semibold text-danger">{labels.belowCost}</span> : null}
        </p>
      ) : null}
      <form action={hideAction}>
        {ids}
        <input type="hidden" name="hidden" value={hidden ? "false" : "true"} />
        <PendingButton className="link min-h-9 font-semibold" pendingLabel={labels.working}>{hidden ? labels.show : labels.hide}</PendingButton>
      </form>
      <details>
        <summary className="link flex min-h-9 cursor-pointer items-center font-semibold">{labels.edit}</summary>
        {/* A new key after each save, so the fields show what is stored now. */}
        <form key={`${price}|${trade}`} action={priceAction} className="mt-1 flex flex-col gap-2">
          {ids}
          <p className="text-muted">{info}</p>
          <label className="flex flex-col gap-1 font-semibold">{labels.price}
            <input name="price" inputMode="decimal" autoComplete="off" maxLength={12} defaultValue={price} className="field" /></label>
          <label className="flex flex-col gap-1 font-semibold">{labels.trade}
            <input name="trade" inputMode="decimal" autoComplete="off" maxLength={12} defaultValue={trade} className="field" /></label>
          <p className="text-muted">{labels.tradeHelp}</p>
          <PendingButton name="op" value="save" className="btn-secondary" pendingLabel={labels.working}>{labels.save}</PendingButton>
          {manual ? <PendingButton name="op" value="auto" className="link min-h-9" pendingLabel={labels.working}>{labels.auto}</PendingButton> : null}
        </form>
      </details>
      <details>
        <summary className="link flex min-h-9 cursor-pointer items-center font-semibold">{labels.rename}</summary>
        <form key={title} action={titleAction} className="mt-1 flex flex-col gap-2">
          {ids}
          {original ? <p className="text-muted">{original}</p> : null}
          <label className="flex flex-col gap-1 font-semibold">{labels.nameLabel}
            <textarea name="title" rows={3} maxLength={200} defaultValue={title || name} className="field" /></label>
          <PendingButton name="op" value="save" className="btn-secondary" pendingLabel={labels.working}>{labels.saveName}</PendingButton>
          {title ? <PendingButton name="op" value="reset" className="link min-h-9" pendingLabel={labels.working}>{labels.resetName}</PendingButton> : null}
        </form>
      </details>
      {error ? <p role="alert" className="font-semibold text-danger">{error}</p> : null}
    </div>
  );
}
