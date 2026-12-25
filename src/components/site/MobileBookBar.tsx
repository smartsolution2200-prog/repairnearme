"use client";

import { usePathname } from "next/navigation";
import { Link } from "@/i18n/navigation";
import Icon from "./Icon";

// Public pages only: not in booking/checkout flows, accounts, admin or partner.
const HIDDEN = [
  "/admin", "/partner", "/tasks", "/devices", "/book", "/booking", "/order", "/parts", "/account",
  "/bookings", "/addresses", "/company", "/login", "/signup", "/forgot-password",
  "/reset-password", "/support", "/track", "/find-repair", "/become-technician", "/kiosk",
];

/** Sticky "Post a repair request" button at the bottom of the screen on phones. */
export default function MobileBookBar({ label }: { label: string }) {
  const path = (usePathname() ?? "/").replace(/^\/(da|en)(?=\/|$)/, "") || "/";
  if (HIDDEN.some((p) => path === p || path.startsWith(`${p}/`))) return null;
  return (
    <>
      {/* Keeps the footer clear of the bar. */}
      <div aria-hidden="true" className="h-20 bg-ink sm:hidden print:hidden" />
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 py-3 shadow-[0_-8px_24px_-16px_rgba(45,42,42,0.4)] sm:hidden print:hidden">
        <Link href="/tasks" className="btn-primary w-full min-h-12 text-base">
          {label}
          <Icon name="arrowRight" className="h-5 w-5" />
        </Link>
      </div>
    </>
  );
}
