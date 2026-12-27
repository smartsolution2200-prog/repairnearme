"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import Icon, { iconName } from "./Icon";
import { NAV_ITEMS, type NavCategory, type NavRepair } from "./nav";
import { toneFor } from "@/lib/category-colors";

const HEADER_ITEMS = NAV_ITEMS.filter((i) => !("footerOnly" in i && i.footerOnly));

const linkBase =
  "inline-flex min-h-12 w-full items-center whitespace-nowrap rounded-xl px-3 text-base font-semibold hover:bg-card hover:text-primary";

/** A link in the wide menu row: the current page has a pink line under it. */
const barLink = (active: boolean) =>
  `inline-flex h-12 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-[15px] font-medium transition-colors hover:text-primary ${active ? "border-b-primary text-primary" : "border-b-transparent text-ink"}`;

const NAV_ICONS = {
  parts: "cart",
  accessories: "plug",
  tasks: "tag",
  findRepair: "users",
  howItWorks: "list",
  business: "building",
  becomePartner: "handshake",
  track: "parcel",
} as const;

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

function CategoryLinks({ categories, onPick }: { categories: NavCategory[]; onPick?: () => void }) {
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
    </ul>
  );
}

/** Desktop "Categories" dropdown: button with aria-expanded, Esc and outside click close it. */
function CategoriesMenu({ categories, repairs }: { categories: NavCategory[]; repairs: NavRepair[] }) {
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

  const active = pathname.startsWith("/repairs") || pathname.startsWith("/devices");
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="nav-categories"
        onClick={() => setOpen((o) => !o)}
        className={barLink(active || open)}
      >
        <Icon name="wrench" className="h-[18px] w-[18px] shrink-0 text-primary" />
        {t("categories")}
        <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div
        id="nav-categories"
        hidden={!open}
        className={`absolute left-0 top-full z-50 mt-1 max-h-[70vh] overflow-y-auto rounded-card border border-border bg-background p-2 shadow-xl ${repairs.length ? "grid w-[54rem] grid-cols-[2fr_1fr] gap-2" : "w-72"}`}
      >
        {repairs.length ? (
          <div>
            <p className={menuHeading}>{t("repairsHeading")}</p>
            <RepairLinks repairs={repairs} wide onPick={() => setOpen(false)} />
          </div>
        ) : null}
        <div className={repairs.length ? "border-l border-border pl-2" : ""}>
          <p className={menuHeading}>{t("devicesHeading")}</p>
          <CategoryLinks categories={categories} onPick={() => setOpen(false)} />
        </div>
      </div>
    </div>
  );
}

type TaskKey = "taskPost" | "taskMine" | "taskFind" | "taskHow";
const TASK_LINKS: { href: "/tasks" | "/partner/tasks" | "/how-it-works"; hash?: string; key: TaskKey; icon: "plus" | "list" | "search" | "check" }[] = [
  { href: "/tasks", hash: "post-heading", key: "taskPost", icon: "plus" },
  { href: "/tasks", hash: "mine-heading", key: "taskMine", icon: "list" },
  { href: "/partner/tasks", key: "taskFind", icon: "search" },
  { href: "/how-it-works", hash: "tasks", key: "taskHow", icon: "check" },
];

function TaskLinks({ onPick }: { onPick?: () => void }) {
  const t = useTranslations("Nav");
  return (
    <ul className="flex flex-col gap-0.5">
      {TASK_LINKS.map((l) => (
        <li key={l.key}>
          <Link href={l.hash ? { pathname: l.href, hash: l.hash } : l.href} onClick={onPick} className={menuItem}>
            <Icon name={iconName(l.icon)} className="h-5 w-5 shrink-0 text-primary" />
            <span>
              <span className="block">{t(l.key)}</span>
              <span className="block text-xs font-normal text-muted">{t(`${l.key}Hint`)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "Repair requests" in the wide menu row: post, see your own, find work (shops), how it works. */
function TasksMenu() {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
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
  const active = (pathname.startsWith("/tasks") && !pathname.startsWith("/tasks/open")) || pathname.startsWith("/partner/tasks");
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-controls="nav-tasks" onClick={() => setOpen((o) => !o)} className={barLink(active || open)}>
        <Icon name={NAV_ICONS.tasks} className="h-[18px] w-[18px] shrink-0 text-primary" />
        {t("tasks")}
        <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div id="nav-tasks" hidden={!open} className="absolute left-0 top-full z-50 mt-1 w-80 rounded-card border border-border bg-background p-2 shadow-xl">
        <TaskLinks onPick={() => setOpen(false)} />
      </div>
    </div>
  );
}

/** The public list of posted repairs: a filled button, so visitors and professionals see it at once. */
function PostedButton({ wide = false }: { wide?: boolean }) {
  const t = useTranslations("Nav");
  const active = usePathname().startsWith("/tasks/open");
  return (
    <Link href="/tasks/open" aria-current={active ? "page" : undefined}
      className={`btn whitespace-nowrap text-white hover:bg-primary ${active ? "bg-primary" : "bg-ink"} ${wide ? "min-h-10 px-4 text-[15px]" : "min-h-12 w-full px-4 text-base"}`}>
      <Icon name="board" className="h-[18px] w-[18px] shrink-0" />
      {t("taskOpen")}
    </Link>
  );
}

/** The webshop link only shows while the shop is open. `bar` is the wide menu row, otherwise the phone menu. */
function NavLinks({ parts, bar = false }: { parts: boolean; bar?: boolean }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  // "tasks" is its own menu (TasksMenu / mobile group); on wide screens "find" is a header button.
  const rest = HEADER_ITEMS.filter((i) => i.key !== "tasks" && !(bar && i.key === "findRepair"));
  const items = parts ? [{ href: "/parts?cat=tilbehor", key: "accessories" } as const, { href: "/parts", key: "parts" } as const, ...rest] : rest;
  return (
    <>
      {items.map(({ href, key }) => {
        const active = pathname.startsWith(href);
        return (
          <li key={key}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={bar ? barLink(active) : `${linkBase} ${active ? "bg-secondary-soft text-primary" : "text-ink"}`}
            >
              {/* The webshop stands out with a soft pink background. */}
              <span className={`inline-flex items-center ${bar ? "gap-2" : "gap-3"} ${key === "parts" && !bar ? "-ml-1.5 rounded-full bg-secondary-soft py-1.5 pl-1.5 pr-4 text-secondary" : ""}`}>
                <Icon name={NAV_ICONS[key]} className={`${bar ? "h-[18px] w-[18px]" : "h-5 w-5"} shrink-0 text-primary`} />
                {t(key)}
              </span>
            </Link>
          </li>
        );
      })}
      {bar ? null : (
        <>
          <li>
            <Link href="/how-it-works" className={`${linkBase} gap-3 text-ink`}>
              <Icon name={NAV_ICONS.howItWorks} className="h-5 w-5 shrink-0 text-primary" />
              {t("howItWorks")}
            </Link>
          </li>
          <li>
            <Link href="/app" className={`${linkBase} gap-3 text-ink`}>
              <Icon name="phone" className="h-5 w-5 shrink-0 text-primary" />
              {t("app")}
            </Link>
          </li>
        </>
      )}
    </>
  );
}

/** An expandable group in the mobile menu (works without JavaScript). */
function MobileGroup({ label, icon, children }: { label: string; icon: "wrench" | "phone" | "tag"; children: React.ReactNode }) {
  return (
    <details className="group/cat">
      <summary className={`${linkBase} cursor-pointer list-none justify-between text-ink [&::-webkit-details-marker]:hidden`}>
        <span className="inline-flex items-center gap-3">
          <Icon name={icon} className="h-5 w-5 shrink-0 text-primary" />
          {label}
        </span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 transition group-open/cat:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="pb-1 pl-2">{children}</div>
    </details>
  );
}

type NavProps = { categories: NavCategory[]; repairs: NavRepair[]; parts: boolean };

/** Wide screens: the menu row under the logo and search. */
export function MainNavBar({ categories, repairs, parts }: NavProps) {
  const t = useTranslations("Nav");
  return (
    <nav aria-label={t("label")} className="hidden xl:block">
      <ul className="-mx-3 flex items-center gap-1">
        {categories.length > 0 || repairs.length > 0 ? (
          <li>
            <CategoriesMenu categories={categories} repairs={repairs} />
          </li>
        ) : null}
        <li>
          <TasksMenu />
        </li>
        <NavLinks parts={parts} bar />
        <li className="ml-auto pr-3">
          <PostedButton wide />
        </li>
      </ul>
    </nav>
  );
}

/** Small screens: a "Menu" button built on <details>, so it also works without JavaScript. */
export default function MobileNav({ categories, repairs, parts }: NavProps) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const details = useRef<HTMLDetailsElement>(null);

  // Close the mobile menu after navigating.
  useEffect(() => {
    if (details.current) details.current.open = false;
  }, [pathname]);

  return (
    <nav aria-label={t("label")} className="order-last xl:hidden">
      <details ref={details} className="group">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-border px-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <Icon name="menu" className="h-5 w-5" />
          <span className="sr-only sm:not-sr-only">{t("menu")}</span>
        </summary>
        <div className="absolute inset-x-4 top-full z-50 mt-1 max-h-[80vh] overflow-y-auto rounded-card border border-border bg-background p-2 shadow-xl sm:left-auto sm:right-6 sm:w-80">
          <ul className="flex flex-col gap-1">
            <li>
              <PostedButton />
            </li>
            <li>
              <MobileGroup label={t("tasks")} icon="tag">
                <TaskLinks />
              </MobileGroup>
            </li>
            {repairs.length ? (
              <li>
                <MobileGroup label={t("repairsHeading")} icon="wrench">
                  <RepairLinks repairs={repairs} />
                </MobileGroup>
              </li>
            ) : null}
            {categories.length > 0 ? (
              <li>
                <MobileGroup label={t("devicesHeading")} icon="phone">
                  <CategoryLinks categories={categories} />
                </MobileGroup>
              </li>
            ) : null}
            <NavLinks parts={parts} />
          </ul>
        </div>
      </details>
    </nav>
  );
}
