import type { QrData } from "@/lib/kiosk/qr";

/** Always black on white, so every scanner can read it. */
export default function QrImage({ data, label, className = "h-48 w-48" }: { data: QrData; label: string; className?: string }) {
  return (
    <svg viewBox={`0 0 ${data.size} ${data.size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={`rounded-lg bg-white ${className}`}>
      <rect width="100%" height="100%" fill="#fff" />
      <path d={data.path} fill="#000" />
    </svg>
  );
}
