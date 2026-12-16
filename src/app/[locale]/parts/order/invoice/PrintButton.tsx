"use client";

export function PrintButton({ label }: { label: string }) {
  return <button type="button" onClick={() => window.print()} className="btn-primary w-fit print:hidden">{label}</button>;
}
