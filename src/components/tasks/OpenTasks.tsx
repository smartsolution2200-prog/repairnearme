import "server-only";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { createServiceClient } from "@/lib/supabase/service";
import { formatKr } from "@/lib/partners/services";

/**
 * Approved, still open repair requests for the public: the list on /tasks/open and the newest on the front page.
 * Only non-personal fields are read (no customer, description, photos, address or phone);
 * the full request and the offer form stay on /partner/tasks, behind the shop's own access.
 */
const PUBLIC_SELECT =
  "id, device_model, budget_ore, budget_max_ore, budget_type, postcode, city, created_at, open_until, " +
  "category:service_categories(name_da, name_en, main:main_categories(name_da, name_en)), brand:brands(name_da, name_en)";

type Named = { name_da: string; name_en: string } | null;
export type PublicTask = {
  id: string; device_model: string; budget_ore: number | null; budget_max_ore: number | null; budget_type: string;
  postcode: string | null; city: string | null; created_at: string; open_until: string | null;
  category: (NonNullable<Named> & { main: Named }) | null; brand: Named;
};

/** "Samsung Galaxy S21", but not "Apple / iPhone iPhone 13" when the customer already typed the brand. */
function deviceTitle(brand: string, model: string) {
  const typed = model.toLowerCase().split(/\s+/);
  const repeated = brand.toLowerCase().split(/[\s/]+/).some((word) => word && typed.includes(word));
  return [repeated ? "" : brand, model].filter(Boolean).join(" ");
}

/** The newest open requests, or null when they cannot be read. Call connection() first: this must run per request. */
export async function loadOpenTasks(limit: number): Promise<PublicTask[] | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db
    .from("repair_tasks")
    .select(PUBLIC_SELECT)
    .eq("status", "open")
    .gt("open_until", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("open tasks load failed", error.code);
    return null;
  }
  return (data ?? []) as unknown as PublicTask[];
}

/** One request as a list item. `heading` follows the headings of the page it is on. */
export async function OpenTaskCard({ task, locale, heading: Heading = "h2" }: { task: PublicTask; locale: Locale; heading?: "h2" | "h3" }) {
  const t = await getTranslations({ locale, namespace: "OpenTasks" });
  const name = (n: Named) => (n ? (locale === "da" ? n.name_da : n.name_en) : "");
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
  const now = new Date().getTime();
  const days = task.open_until ? Math.max(0, Math.ceil((Date.parse(task.open_until) - now) / 86_400_000)) : null;
  const budget = task.budget_ore == null
    ? t("budgetNone")
    : task.budget_max_ore != null && task.budget_max_ore !== task.budget_ore
      ? `${formatKr(task.budget_ore, locale)} – ${formatKr(task.budget_max_ore, locale)}`
      : formatKr(task.budget_ore, locale);
  return (
    <li className="surface flex flex-col gap-2">
      <p className="text-xs font-bold uppercase tracking-wider text-primary">
        {[name(task.category?.main ?? null), name(task.category)].filter(Boolean).join(" · ")}
      </p>
      <Heading className="text-lg font-semibold">{deviceTitle(name(task.brand), task.device_model)}</Heading>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">{t("budget")}</dt><dd className="font-semibold">{budget}</dd>
        <dt className="text-muted">{t("area")}</dt><dd>{[task.postcode, task.city].filter(Boolean).join(" ") || t("areaNone")}</dd>
        <dt className="text-muted">{t("posted")}</dt><dd>{date.format(new Date(task.created_at))}</dd>
        {days != null ? (<><dt className="text-muted">{t("open")}</dt><dd>{t("daysLeft", { days })}</dd></>) : null}
      </dl>
      <Link href="/partner/tasks" className="btn-primary mt-auto self-start">{t("offer")}</Link>
    </li>
  );
}
