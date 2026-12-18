import qrcode from "qrcode-generator";

export type QrData = { size: number; path: string };

/** A QR code as one SVG path, with the quiet zone included. */
export function qrData(text: string): QrData {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { size: n + 8, path };
}
