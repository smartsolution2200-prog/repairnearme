import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { createServiceClient } from "@/lib/supabase/service";
import { formatKr } from "@/lib/partners/services";

/**
 * Public board of approved, still open repair requests, so professionals can see there is work.
 * Only non-personal fields are read (no customer, description, photos, address or phone);
 * the full request and the offer form stay on /partner/tasks, behind the shop's own access.
 */
const PUBLIC_SELECT =
  "id, device_model, budget_ore, budget_max_ore, budget_type, postcode, city, created_at, open_until, " +
  "category:service_categories(name_da, name_en, main:main_categories(name_da, name_en)), brand:brands(name_da, name_en)";

type Named = { name_da: string; name_en: string } | null;
type PublicTask = {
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

export async function generateMetadata({ params }: PageProps<"/[locale]/tasks/open">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "OpenTasks" });
  return { title: t("title"), description: t("intro"), ...pageAddress(locale, "/tasks/open") };
}

export default async function OpenTasksPage({ params }: PageProps<"/[locale]/tasks/open">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "OpenTasks" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <p className="eyebrow">{t("eyebrow")}</p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="max-w-2xl text-muted">{t("intro")}</p>
      <p className="flex flex-wrap gap-3">
        <Link href="/partner/tasks" className="btn-primary">{t("offerCta")}</Link>
        <Link href="/tasks" className="link self-center">{t("postCta")}</Link>
      </p>
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Board locale={locale} />
      </Suspense>
    </div>
  );
}

async function Board({ locale }: { locale: Locale }) {
  await connection();
  const t = await getTranslations({ locale, namespace: "OpenTasks" });
  const db = createServiceClient();
  if (!db) return <p className="alert-warning">{t("notAvailable")}</p>;
  const { data, error } = await db
    .from("repair_tasks")
    .select(PUBLIC_SELECT)
    .eq("status", "open")
    .gt("open_until", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("open tasks board load failed", error.code);
    return <p className="alert-warning">{t("notAvailable")}</p>;
  }
  const tasks = (data ?? []) as unknown as PublicTask[];
  if (!tasks.length) return <p className="surface text-muted">{t("empty")}</p>;

  const name = (n: Named) => (n ? (locale === "da" ? n.name_da : n.name_en) : "");
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
  const now = new Date().getTime();
  return (
    <>
      <p className="text-sm font-semibold">{t("count", { count: tasks.length })}</p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tasks.map((task) => {
          const days = task.open_until ? Math.max(0, Math.ceil((Date.parse(task.open_until) - now) / 86_400_000)) : null;
          const budget = task.budget_ore == null
            ? t("budgetNone")
            : task.budget_max_ore != null && task.budget_max_ore !== task.budget_ore
              ? `${formatKr(task.budget_ore, locale)} – ${formatKr(task.budget_max_ore, locale)}`
              : formatKr(task.budget_ore, locale);
          return (
            <li key={task.id} className="surface flex flex-col gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-primary">
                {[name(task.category?.main ?? null), name(task.category)].filter(Boolean).join(" · ")}
              </p>
              <h2 className="text-lg font-semibold">{deviceTitle(name(task.brand), task.device_model)}</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted">{t("budget")}</dt><dd className="font-semibold">{budget}</dd>
                <dt className="text-muted">{t("area")}</dt><dd>{[task.postcode, task.city].filter(Boolean).join(" ") || t("areaNone")}</dd>
                <dt className="text-muted">{t("posted")}</dt><dd>{date.format(new Date(task.created_at))}</dd>
                {days != null ? (<><dt className="text-muted">{t("open")}</dt><dd>{t("daysLeft", { days })}</dd></>) : null}
              </dl>
              <Link href="/partner/tasks" className="btn-primary mt-auto self-start">{t("offer")}</Link>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">{t("privacy")}</p>
    </>
  );
}
