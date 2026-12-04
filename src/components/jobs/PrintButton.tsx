"use client";

/** Opens the browser's print dialog (print or save as PDF). Hidden on paper. */
export default function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex min-h-11 items-center justify-center self-start rounded-full border border-foreground px-5 font-semibold hover:bg-card print:hidden"
    >
      {label}
    </button>
  );
}
