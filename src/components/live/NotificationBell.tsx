"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import Icon from "@/components/site/Icon";
import { NOTICES_EVENT, saveInbox, type Notice, type NoticesDetail } from "./LiveToasts";

const DOT = { green: "bg-success", red: "bg-danger", blue: "bg-secondary", amber: "bg-warning" } as const;

/** Header bell: the signed-in user's notices with an unread count. */
export default function NotificationBell() {
  const t = useTranslations("Toasts");
  const locale = useLocale();
  const [state, setState] = useState<NoticesDetail>({ uid: null, notices: [] });
  const uid = state.uid;
  const box = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<NoticesDetail>).detail);
    window.addEventListener(NOTICES_EVENT, on);
    return () => window.removeEventListener(NOTICES_EVENT, on);
  }, []);

  useEffect(() => {
    if (box.current) box.current.open = false;
  }, [pathname]);

  const unread = state.notices.filter((n) => !n.read).length;
  const markRead = () => {
    const all: Notice[] = state.notices.map((n) => ({ ...n, read: true }));
    saveInbox(uid, all);
  };
  const time = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "short", timeStyle: "short" });

  return (
    <details ref={box} className="relative">
      <summary
        aria-label={unread ? t("bellUnread", { count: unread }) : t("bell")}
        title={t("bell")}
        className="relative inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full text-ink hover:bg-card [&::-webkit-details-marker]:hidden"
      >
        <Icon name="bell" className="h-6 w-6" />
        {unread ? (
          <span aria-hidden="true" className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-xs font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </summary>
      <div className="fixed inset-x-4 top-16 z-50 rounded-card sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[22rem] border border-border bg-background p-3 text-foreground shadow-xl">
        <div className="flex items-center justify-between gap-2 px-1 pb-2">
          <p className="font-semibold">{t("bell")}</p>
          {unread ? (
            <button type="button" onClick={markRead} className="link min-h-11 text-sm">{t("markRead")}</button>
          ) : null}
        </div>
        {!uid ? (
          <p className="px-1 pb-2 text-sm text-muted">
            {t("signedOut")}{" "}
            <Link href="/login" className="link">{t("login")}</Link>
          </p>
        ) : state.notices.length ? (
          <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto">
            {state.notices.map((n) => (
              <li key={n.id}>
                <Link
                  href={n.query ? { pathname: n.href, query: n.query } : n.href}
                  className={`flex gap-3 rounded-lg p-2 hover:bg-card ${n.read ? "" : "bg-secondary-soft"}`}
                >
                  <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[n.tone]}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{n.title}</span>
                    {n.body ? <span className="block break-words text-sm text-muted">{n.body}</span> : null}
                    <span className="block text-xs text-muted">{time.format(new Date(n.at))}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-1 pb-2 text-sm text-muted">{t("empty")}</p>
        )}
      </div>
    </details>
  );
}
