import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

/** The kiosk app's icon (192 or 512 px): a white phone on the brand colour. */
export function GET(request: NextRequest) {
  const size = request.nextUrl.searchParams.get("size") === "512" ? 512 : 192;
  const u = size / 16;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#e5195f" }}>
        <div style={{ width: u * 5.5, height: u * 9, borderRadius: u, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: u * 3.5, height: u * 3.5, border: `${u * 0.8}px solid #e5195f`, borderRadius: u * 0.4 }} />
        </div>
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } },
  );
}
