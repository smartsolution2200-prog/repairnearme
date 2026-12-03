"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { useFormStatus } from "react-dom";

type FieldProps = {
  id: string;
  label: string;
  hint?: string;
  /** Set when this field caused the current error, to link it for screen readers. */
  errorId?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id">;

export function Field({ id, label, hint, errorId, ...input }: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        name={id}
        aria-describedby={describedBy}
        aria-invalid={errorId ? true : undefined}
        className="min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger"
        {...input}
      />
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
}: {
  children: ReactNode;
  pendingLabel: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-70"
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

/** Error or success box. role=alert/status makes screen readers announce it. */
export function FormMessage({
  id,
  tone,
  children,
}: {
  id?: string;
  tone: "error" | "success";
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-lg border border-danger bg-danger-soft px-4 py-3 text-sm text-danger"
          : "rounded-lg border border-success bg-success-soft px-4 py-3 text-sm text-success"
      }
    >
      {children}
    </div>
  );
}

export function AuthCard({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {intro ? <p className="text-muted">{intro}</p> : null}
      </div>
      <div className="rounded-card border border-border bg-card p-6">
        {children}
      </div>
    </div>
  );
}
