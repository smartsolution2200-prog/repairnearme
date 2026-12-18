"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/auth/FormParts";
import { PendingButton } from "@/components/site/PendingButton";
import { type SignState, signContract } from "@/lib/contracts/actions";

type Props = {
  locale: string; kind: string; subject: string; version: string;
  texts: { name: string; nameHint: string; accept: string; sign: string; signing: string; errors: Record<NonNullable<SignState["error"]>, string> };
};

/** Name, "I accept" and sign. */
export default function SignForm({ locale, kind, subject, version, texts }: Props) {
  const [state, action] = useActionState(signContract, {} as SignState);
  const id = `sign-${subject}`;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="subject" value={subject} />
      <input type="hidden" name="version" value={version} />
      {state.error ? <FormMessage tone="error">{texts.errors[state.error]}</FormMessage> : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold">{texts.name}</label>
        <input id={id} name="name" required minLength={3} maxLength={200} autoComplete="name" defaultValue={state.name ?? ""}
          aria-describedby={`${id}-hint`} aria-invalid={state.error === "name" ? true : undefined}
          className="min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger" />
        <p id={`${id}-hint`} className="text-sm text-muted">{texts.nameHint}</p>
      </div>
      <label className="flex min-h-11 items-start gap-3">
        <input type="checkbox" name="accept" value="1" required className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--primary)]" />
        <span>{texts.accept}</span>
      </label>
      <div><PendingButton className="btn-primary" pendingLabel={texts.signing}>{texts.sign}</PendingButton></div>
    </form>
  );
}
