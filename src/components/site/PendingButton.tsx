"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";

/**
 * Submit button with clear feedback: disabled with a spinner and a "working"
 * label while its form is being sent. With several buttons in one form, only
 * the pressed one (matching name/value) shows the spinner; all are disabled.
 */
export function PendingButton({ children, pendingLabel, className, name, value, disabled }: {
  children: ReactNode; pendingLabel: string; className: string; name?: string; value?: string; disabled?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const mine = pending && (!name || data?.get(name) === value);
  return (
    <button type="submit" name={name} value={value} disabled={disabled || pending} aria-busy={mine || undefined} className={className}>
      {mine ? (
        <>
          <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          {pendingLabel}
        </>
      ) : children}
    </button>
  );
}

/** Reloads the page data every few seconds while something runs in the background. */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
