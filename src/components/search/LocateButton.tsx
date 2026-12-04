"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter, usePathname } from "@/i18n/navigation";
import Icon from "@/components/site/Icon";

type State = "idle" | "locating" | "denied" | "unavailable" | "unsupported";

/**
 * "Use my current location". Asks the browser for the position only when the
 * user presses the button, then searches with it. The position is sent in
 * the page address only, rounded on the server, and never stored.
 */
export default function LocateButton({ keep }: { keep: Record<string, string | string[]> }) {
  const t = useTranslations("Search");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>("idle");

  function locate() {
    if (!("geolocation" in navigator)) return setState("unsupported");
    setState("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const query: Record<string, string | string[]> = { ...keep };
        delete query.q;
        query.lat = pos.coords.latitude.toFixed(5);
        query.lng = pos.coords.longitude.toFixed(5);
        setState("idle");
        router.push({ pathname: pathname as "/find-repair", query });
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={locate}
        disabled={state === "locating"}
        className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-full border border-foreground px-5 font-semibold hover:bg-card disabled:opacity-60"
      >
        <Icon name="pin" className="h-5 w-5" />
        {state === "locating" ? t("locating") : t("useLocation")}
      </button>
      <p role="status" aria-live="polite" className="text-sm text-danger">
        {state === "denied" || state === "unavailable" || state === "unsupported"
          ? t(`locate.${state}`)
          : ""}
      </p>
    </div>
  );
}
