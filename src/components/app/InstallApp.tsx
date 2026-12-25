"use client";

import { useSyncExternalStore } from "react";
import Icon from "@/components/site/Icon";

type InstallEvent = Event & { prompt: () => Promise<unknown> };
type InstallWindow = Window & { rnmInstall?: InstallEvent | null };

/**
 * Runs before the page's own code (see the layout), because browsers offer the
 * installation only once and early. InstallApp shows its button when it is kept here.
 */
export const KEEP_INSTALL_OFFER =
  'addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.rnmInstall=e;dispatchEvent(new Event("rnm-install"))});addEventListener("appinstalled",function(){window.rnmInstall=null;dispatchEvent(new Event("rnm-install"))})';

function subscribe(onChange: () => void) {
  window.addEventListener("rnm-install", onChange);
  return () => window.removeEventListener("rnm-install", onChange);
}
const snapshot = () => {
  const inApp = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  return inApp ? "installed" : (window as InstallWindow).rnmInstall ? "ready" : "guide";
};

/** "Install the app" where the browser can do it with one tap; elsewhere the page's guide shows how. */
export default function InstallApp({ labels }: { labels: { install: string; installed: string; guide: string } }) {
  const state = useSyncExternalStore(subscribe, snapshot, () => "guide");
  if (state === "installed") return <p role="status" className="alert-info">{labels.installed}</p>;
  if (state === "guide") return <p className="alert-info">{labels.guide}</p>;
  const install = async () => {
    const w = window as InstallWindow;
    const offer = w.rnmInstall;
    // The offer can be used only once.
    w.rnmInstall = null;
    await offer?.prompt();
    window.dispatchEvent(new Event("rnm-install"));
  };
  return (
    <button type="button" onClick={() => void install()} className="btn-primary min-h-12 self-start px-7 text-base">
      <Icon name="phone" className="h-5 w-5" />
      {labels.install}
    </button>
  );
}
