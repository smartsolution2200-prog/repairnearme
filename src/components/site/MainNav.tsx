"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import Icon from "./Icon";
import { NAV_ITEMS } from "./nav";


function NavLinks({ onDark = false }: { onDark?: boolean }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  return (
    <ul className={onDark ? "flex flex-col gap-1" : "flex items-center gap-1"}>
      {NAV_ITEMS.map(({ href, key }) => {
        const active = pathname.startsWith(href);
        return (
          <li key={key}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 w-full items-center whitespace-nowrap rounded-full px-3 text-[0.95rem] font-semibold hover:bg-card hover:text-primary ${
                active ? "bg-secondary-soft text-primary" : "text-ink"
              }`}
            >
              {t(key)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Main navigation. Wide screens show the links inline; small screens get a
 * disclosure ("Menu") built on <details>, so it also works without JavaScript.
 */
export default function MainNav() {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const details = useRef<HTMLDetailsElement>(null);

  // Close the mobile menu after navigating.
  useEffect(() => {
    if (details.current) details.current.open = false;
  }, [pathname]);

  return (
    <nav aria-label={t("label")} className="order-last xl:order-none xl:flex xl:flex-1 xl:justify-center">
      <div className="hidden xl:block">
        <NavLinks />
      </div>
      <details ref={details} className="group xl:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-border px-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <Icon name="menu" className="h-5 w-5" />
          <span className="sr-only sm:not-sr-only">{t("menu")}</span>
        </summary>
        <div className="absolute inset-x-4 top-full z-50 mt-1 rounded-card border border-border bg-background p-2 shadow-xl sm:left-auto sm:right-6 sm:w-80">
          <NavLinks onDark />
        </div>
      </details>
    </nav>
  );
}
