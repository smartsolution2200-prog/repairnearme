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
    <ul className={onDark ? "flex flex-col gap-1" : "flex flex-wrap items-center gap-1"}>
      {NAV_ITEMS.map(({ href, key }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <li key={key}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 w-full items-center rounded-full px-3 text-sm font-medium hover:bg-card ${
                active ? "text-primary underline decoration-2 underline-offset-8" : "text-foreground"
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
    <nav aria-label={t("label")} className="order-last w-full lg:order-none lg:w-auto">
      <div className="hidden lg:block">
        <NavLinks />
      </div>
      <details ref={details} className="group lg:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-border px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <Icon name="menu" className="h-5 w-5" />
          {t("menu")}
        </summary>
        <div className="mt-2 rounded-card border border-border bg-background p-2">
          <NavLinks onDark />
        </div>
      </details>
    </nav>
  );
}
