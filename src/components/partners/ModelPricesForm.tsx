"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import { type ModelPricesState, saveModelPrices } from "@/lib/partners/model-prices-actions";

type Props = { partnerId: string; canEdit: boolean; initialText: string };

export default function ModelPricesForm({ partnerId, canEdit, initialText }: Props) {
  const t = useTranslations("Partners.modelPrices");
  const locale = useLocale();
  const [state, action] = useActionState(saveModelPrices, { status: "idle" } as ModelPricesState);
  const text = state.text ?? initialText;
  const hasLineErrors = state.status === "error" && !!state.lines?.length;

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="partnerId" value={partnerId} />
      {state.status === "saved" ? <FormMessage tone="success">{t("saved", { count: state.saved ?? 0 })}</FormMessage> : null}
      {state.status === "error" ? <FormMessage tone="error">{t(`errors.${state.error ?? "generic"}`)}</FormMessage> : null}
      {hasLineErrors ? (
        <ul id="price-lines-errors" className="flex flex-col gap-1 rounded-card border border-danger p-4 text-sm text-danger">
          {state.lines!.map((l) => (
            <li key={l.line}>
              {t("lineError", { line: l.line, reason: t(`reasons.${l.reason}`) })} <span className="text-foreground">{l.text}</span>
            </li>
          ))}
          {state.more ? <li>{t("moreErrors", { count: state.more })}</li> : null}
        </ul>
      ) : null}
      <div className="flex flex-col gap-2 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
        <label htmlFor="prices" className="text-lg font-semibold">
          {t("label")}
        </label>
        <p id="prices-hint" className="text-sm text-muted">{t("hint")}</p>
        <textarea
          key={text === initialText ? "init" : "sent"}
          id="prices"
          name="prices"
          defaultValue={text}
          rows={18}
          spellCheck={false}
          readOnly={!canEdit}
          aria-describedby={hasLineErrors ? "prices-hint price-lines-errors" : "prices-hint"}
          aria-invalid={hasLineErrors || undefined}
          placeholder={t("placeholder")}
          className="rounded-lg border border-muted bg-background px-3 py-2 font-mono text-sm text-foreground aria-invalid:border-danger"
        />
      </div>
      {canEdit ? <SubmitButton pendingLabel={t("saving")}>{t("save")}</SubmitButton> : null}
    </form>
  );
}
