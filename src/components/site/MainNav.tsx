"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import Icon, { iconName } from "./Icon";
import { NAV_ITEMS, type NavCategory, type NavRepair } from "./nav";
import { toneFor } from "@/lib/category-colors";

const HEADER_ITEMS = NAV_ITEMS.filter((i) => !("footerOnly" in i && i.footerOnly));

const linkBase =
  "inline-flex min-h-11 w-full items-center whitespace-nowrap rounded-full px-2.5 text-[0.9rem] font-semibold 2xl:px-3 2xl:text-[0.95rem] hover:bg-card hover:text-primary";

const menuItem = "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-ink hover:bg-card hover:text-primary";
const menuHeading = "px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted";

function RepairLinks({ repairs, wide = false, onPick }: { repairs: NavRepair[]; wide?: boolean; onPick?: () => void }) {
  const t = useTranslations("Nav");
  return (
    <ul className={wide ? "grid grid-cols-2 gap-x-2" : "flex flex-col gap-0.5"}>
      {repairs.map((r) => (
        <li key={r.slug}>
          <Link href={`/repairs/${r.slug}`} className={menuItem} onClick={onPick}>
            <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${toneFor(r.slug).soft} ${toneFor(r.slug).icon}`}>
              <Icon name={iconName(r.icon)} className="h-5 w-5" />
            </span>
            {r.name}
          </Link>
        </li>
      ))}
      <li>
        <Link href="/repairs" className={`${menuItem} text-primary`} onClick={onPick}>
          <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary-soft">
            <Icon name="grid" className="h-5 w-5 text-primary" />
          </span>
          {t("allRepairs")}
        </Link>
      </li>
    </ul>
  );
}

function CategoryLinks({ categories, parts, onPick }: { categories: NavCategory[]; parts: boolean; onPick?: () => void }) {
  const t = useTranslations("Nav");
  const item = menuItem;
  return (
    <ul className="flex flex-col gap-0.5">
      {categories.map((c) => (
        <li key={c.key}>
          <Link href={{ pathname: "/devices", query: { group: c.key } }} className={item} onClick={onPick}>
            <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${c.image ? "border border-border bg-white" : toneFor(c.key).soft}`}>
              {c.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.image} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 object-contain" />
              ) : (
                <Icon name="phone" className={`h-5 w-5 ${toneFor(c.key).icon}`} />
              )}
            </span>
            {c.label}
          </Link>
        </li>
      ))}
      <li>
        <Link href="/devices" className={`${item} text-primary`} onClick={onPick}>
          <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary-soft">
            <Icon name="grid" className="h-5 w-5 text-primary" />
          </span>
          {t("allDevices")}
        </Link>
      </li>
      {parts ? (
        <li className="mt-1 border-t border-border pt-1">
          <Link href="/parts" className={item} onClick={onPick}>
            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-card">
              <Icon name="cart" className="h-5 w-5 text-primary" />
            </span>
            {t("parts")}
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

/** Desktop "Categories" dropdown: button with aria-expanded, Esc and outside click close it. */
function CategoriesMenu({ categories, repairs, parts }: { categories: NavCategory[]; repairs: NavRepair[]; parts: boolean }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const active = pathname.startsWith("/repairs") || pathname.startsWith("/devices") || pathname.startsWith("/parts");
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="nav-categories"
        onClick={() => setOpen((o) => !o)}
        className={`${linkBase} gap-1 ${active || open ? "bg-secondary-soft text-primary" : "text-ink"}`}
      >
        {t("categories")}
        <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div
        id="nav-categories"
        hidden={!open}
        className={`absolute left-0 top-full z-50 mt-2 max-h-[75vh] overflow-y-auto rounded-card border border-border bg-background p-2 shadow-xl ${repairs.length ? "grid w-[54rem] grid-cols-[2fr_1fr] gap-2" : "w-72"}`}
      >
        {repairs.length ? (
          <div>
            <p className={menuHeading}>{t("repairsHeading")}</p>
            <RepairLinks repairs={repairs} wide onPick={() => setOpen(false)} />
          </div>
        ) : null}
        <div className={repairs.length ? "border-l border-border pl-2" : ""}>
          <p className={menuHeading}>{t("devicesHeading")}</p>
          <CategoryLinks categories={categories} parts={parts} onPick={() => setOpen(false)} />
        </div>
      </div>
    </div>
  );
}

function NavLinks({ onDark = false }: { onDark?: boolean }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  return (
    <>
      {HEADER_ITEMS.map(({ href, key }) => {
        const active = pathname.startsWith(href);
        return (
          <li key={key}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`${linkBase} ${active ? "bg-secondary-soft text-primary" : "text-ink"}`}
            >
              {t(key)}
            </Link>
          </li>
        );
      })}
      {onDark ? (
        <li>
          <Link href="/how-it-works" className={`${linkBase} text-ink`}>{t("howItWorks")}</Link>
        </li>
      ) : null}
    </>
  );
}

/** An expandable group in the mobile menu (works without JavaScript). */
function MobileGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="group/cat">
      <summary className={`${linkBase} cursor-pointer list-none justify-between text-ink [&::-webkit-details-marker]:hidden`}>
        {label}
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 transition group-open/cat:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="pb-1 pl-2">{children}</div>
    </details>
  );
}

/**
 * Main navigation. Wide screens show the links inline; small screens get a
 * disclosure ("Menu") built on <details>, so it also works without JavaScript.
 */
export default function MainNav({ categories, repairs, parts }: { categories: NavCategory[]; repairs: NavRepair[]; parts: boolean }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const details = useRef<HTMLDetailsElement>(null);

  // Close the mobile menu after navigating.
  useEffect(() => {
    if (details.current) details.current.open = false;
  }, [pathname]);

  const hasCategories = categories.length > 0 || repairs.length > 0 || parts;
  return (
    <nav aria-label={t("label")} className="order-last xl:order-none xl:flex xl:flex-1 xl:justify-center">
      <ul className="hidden items-center gap-0.5 xl:flex">
        {hasCategories ? (
          <li>
            <CategoriesMenu categories={categories} repairs={repairs} parts={parts} />
          </li>
        ) : null}
        <NavLinks />
      </ul>
      <details ref={details} className="group xl:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-border px-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <Icon name="menu" className="h-5 w-5" />
          <span className="sr-only sm:not-sr-only">{t("menu")}</span>
        </summary>
        <div className="absolute inset-x-4 top-full z-50 mt-1 max-h-[80vh] overflow-y-auto rounded-card border border-border bg-background p-2 shadow-xl sm:left-auto sm:right-6 sm:w-80">
          <ul className="flex flex-col gap-1">
            {repairs.length ? (
              <li>
                <MobileGroup label={t("repairsHeading")}>
                  <RepairLinks repairs={repairs} />
                </MobileGroup>
              </li>
            ) : null}
            {categories.length > 0 || parts ? (
              <li>
                <MobileGroup label={t("devicesHeading")}>
                  <CategoryLinks categories={categories} parts={parts} />
                </MobileGroup>
              </li>
            ) : null}
            <NavLinks onDark />
          </ul>
        </div>
      </details>
    </nav>
  );
}
