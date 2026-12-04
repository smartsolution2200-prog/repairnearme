/** Five stars filled to the nearest whole star. Decorative: callers give the text. */
export default function Stars({ value, className = "" }: { value: number; className?: string }) {
  const full = Math.round(value);
  return (
    <span aria-hidden="true" className={`tracking-tight text-star ${className}`}>
      {"★".repeat(full)}
      <span className="text-muted">{"★".repeat(5 - full)}</span>
    </span>
  );
}
