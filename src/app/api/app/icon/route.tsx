import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

const SIZES = [180, 192, 512];

/** The app's icon (180, 192 or 512 px): a white wrench on the brand colour, clear of the edges so phones can round it. */
export function GET(request: NextRequest) {
  const asked = Number(request.nextUrl.searchParams.get("size"));
  const size = SIZES.includes(asked) ? asked : 192;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#e5195f" }}>
        <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path fill="#fff" d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } },
  );
}
