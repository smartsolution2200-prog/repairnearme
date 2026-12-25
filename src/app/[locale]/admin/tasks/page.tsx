import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { reviewTask } from "@/lib/tasks/actions";
import TaskSummary, { TASK_SELECT, type TaskRow, taskPhotoUrls } from "@/components/tasks/TaskSummary";
import { FormMessage } from "@/components/auth/FormParts";

const FILTERS = ["pending_review", "open", "all"] as const;
type Filter = (typeof FILTERS)[number];
type Offer = { id: number; task_id: string; amount_ore: number; note: string | null; status: string; partner: { display_name: string } | null };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/tasks">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return { title: t("adminTitle"), robots: { index: false } };
}

export default async function AdminTasksPage({ params, searchParams }: PageProps<"/[locale]/admin/tasks">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminTasks locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminTasks({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. The database checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  const sp = await searchParams;

  const supabase = await createClient();
  const { data, error } = await supabase.from("repair_tasks").select(TASK_SELECT).order("created_at", { ascending: false }).limit(300);
  if (error) console.error("admin tasks load failed", error.code);
  const all = (data ?? []) as unknown as TaskRow[];
  // With nothing waiting for approval, open on the approved (open) requests instead of an empty list.
  const filter: Filter = FILTERS.includes(sp.show as Filter)
    ? (sp.show as Filter)
    : all.some((r) => r.status === "pending_review") ? "pending_review" : "open";
  const shown = all.filter((r) => filter === "all" || r.status === filter);
  const offers = shown.length
    ? (((await supabase.from("repair_task_offers").select("id, task_id, amount_ore, note, status, partner:partners(display_name)")
        .in("task_id", shown.map((r) => r.id)).order("id")).data ?? []) as unknown as Offer[])
    : [];
  const photos = await taskPhotoUrls(shown);

  return (
    <>
      <p><Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link></p>
      <h1 className="page-title">{t("adminTitle")}</h1>
      <p className="text-muted">{t("adminIntro")}</p>
      {error || sp.error ? <FormMessage tone="error">{t("errors.generic")}</FormMessage> : null}
      {sp.done ? <FormMessage tone="success">{t("adminDone")}</FormMessage> : null}

      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={{ pathname: "/admin/tasks", query: { show: f } }}
                aria-current={f === filter ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                  f === filter ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                }`}
              >
                {t(`filters.${f}`)} ({all.filter((r) => f === "all" || r.status === f).length})
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {shown.length === 0 ? <p className="surface-muted text-muted">{t("adminEmpty")}</p> : null}
      <ul className="flex flex-col gap-4">
        {shown.map((task) => {
          const list = offers.filter((o) => o.task_id === task.id);
          return (
            <li key={task.id} className="surface flex flex-col gap-4">
              <TaskSummary task={task} locale={locale} photos={photos} headingLevel={2} />
              {task.review_note ? <p className="text-sm text-muted">{t("reviewNote", { note: task.review_note })}</p> : null}
              {list.length ? (
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{t("offers", { n: list.length })}</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {list.map((o) => (
                      <li key={o.id}>
                        {formatKr(o.amount_ore, locale)} · {o.partner?.display_name ?? t("shop")} · {t(`offerStatus.${o.status as "pending"}`)}
                        {o.note ? ` · ${o.note}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {task.status === "assigned" && task.job_id ? (
                <p><Link href={{ pathname: "/booking", query: { id: task.job_id } }} className="link font-semibold">{t("openBooking")}</Link></p>
              ) : null}
              {task.status === "pending_review" || task.status === "open" ? (
                <form action={reviewTask} className="flex flex-col gap-3 border-t border-border pt-4">
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="taskId" value={task.id} />
                  <input type="hidden" name="show" value={filter} />
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`note-${task.id}`} className="text-sm font-semibold">{t("adminNote")}</label>
                    <input id={`note-${task.id}`} name="note" maxLength={500} className="field" />
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {task.status === "pending_review" ? (
                      <button type="submit" name="decision" value="approve" className="btn-primary">{t("approve")}</button>
                    ) : null}
                    <button type="submit" name="decision" value="reject" className="btn-outline">
                      {task.status === "open" ? t("close") : t("reject")}
                    </button>
                  </div>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
