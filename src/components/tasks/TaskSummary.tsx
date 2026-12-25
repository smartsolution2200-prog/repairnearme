import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { TASK_BADGE, type BudgetType, type ServiceType, type Urgency, isVideoPath, shownTaskStatus, type TaskStatus } from "@/lib/tasks/tasks";

/** The columns every task page reads (row rules decide which tasks come back). */
export const TASK_SELECT =
  "id, device_model, description, budget_ore, postcode, photo_paths, status, review_note, open_until, job_id, created_at, " +
  "details, budget_type, budget_max_ore, city, urgency, preferred_date, service_types, " +
  "category:service_categories(name_da, name_en, main:main_categories(name_da, name_en)), brand:brands(name_da, name_en)";

type Named = { name_da: string; name_en: string } | null;
export type TaskRow = {
  id: string; device_model: string; description: string; budget_ore: number | null; postcode: string | null;
  photo_paths: string[]; status: TaskStatus; review_note: string | null; open_until: string | null; job_id: string | null;
  created_at: string; details: Record<string, string>; budget_type: BudgetType; budget_max_ore: number | null; city: string | null;
  urgency: Urgency; preferred_date: string | null; service_types: ServiceType[];
  category: (NonNullable<Named> & { main: Named }) | null; brand: Named;
};

/** Signed links (1 hour) for the photos of the given tasks; storage rules check who may see them. */
export async function taskPhotoUrls(tasks: TaskRow[]): Promise<Map<string, string>> {
  const paths = tasks.flatMap((t) => t.photo_paths ?? []);
  if (!paths.length) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("task-photos").createSignedUrls(paths, 3600);
  if (error) console.error("task photo links failed", error.message);
  const urls = new Map<string, string>();
  for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  return urls;
}

/** What needs fixing, the answers, budget, area, pictures and videos of one request, with its status badge. */
export default async function TaskSummary({ task, locale, photos, headingLevel = 3 }: { task: TaskRow; locale: Locale; photos: Map<string, string>; headingLevel?: 2 | 3 }) {
  const t = await getTranslations({ locale, namespace: "Tasks" });
  const name = (n: Named) => (n ? (locale === "da" ? n.name_da : n.name_en) : "");
  const shown = shownTaskStatus(task.status, task.open_until, new Date());
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
  const H = headingLevel === 2 ? "h2" : "h3";
  const files = (task.photo_paths ?? []).flatMap((p) => (photos.has(p) ? [{ url: photos.get(p)!, video: isVideoPath(p) }] : []));
  const pictures = files.filter((f) => !f.video);
  const videos = files.filter((f) => f.video);
  const kr = (ore: number) => formatKr(ore, locale);
  const budget = task.budget_ore === null ? t("noBudget")
    : task.budget_max_ore !== null ? t("budgetRange", { from: kr(task.budget_ore), to: kr(task.budget_max_ore) })
    : t("budget", { price: kr(task.budget_ore) });
  // Pick-list answers are stored as keys, typed answers as text.
  const answer = (key: string, value: string) => (t.has(`options.${key}.${value}`) ? t(`options.${key}.${value}`) : value);
  const facts: [string, string][] = [
    [t("where"), (task.service_types ?? []).map((s) => t(`serviceTypes.${s}`)).join(", ")],
    [t("when"), [t(`urgency.${task.urgency}`), task.preferred_date ? date.format(new Date(`${task.preferred_date}T12:00:00Z`)) : null].filter(Boolean).join(" · ")],
    ...Object.entries(task.details ?? {}).filter(([k]) => t.has(`details.${k}`)).map(([k, v]): [string, string] => [t(`details.${k}`), answer(k, v)]),
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <H className="text-lg font-semibold">{[name(task.brand), task.device_model].filter(Boolean).join(" ")}</H>
        <span className={TASK_BADGE[shown]}>{t(`status.${shown}`)}</span>
      </div>
      <p className="text-sm text-muted">
        {[name(task.category?.main ?? null), name(task.category), task.postcode ? t("area", { postcode: [task.postcode, task.city].filter(Boolean).join(" ") }) : null, t("posted", { date: date.format(new Date(task.created_at)) }),
          task.status === "open" && task.open_until && shown === "open" ? t("openUntil", { date: date.format(new Date(task.open_until)) }) : null]
          .filter(Boolean).join(" · ")}
      </p>
      <p className="whitespace-pre-line">{task.description}</p>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[11rem_1fr]">
        {facts.map(([label, value]) => (
          <div key={label} className="contents"><dt className="font-semibold">{label}</dt><dd className="break-words">{value}</dd></div>
        ))}
      </dl>
      <p className="font-semibold">{budget}</p>
      {pictures.length ? (
        <ul className="flex flex-wrap gap-2" aria-label={t("photos")}>
          {pictures.map(({ url: u }, i) => (
            <li key={u}>
              <a href={u} target="_blank" rel="noopener noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link */}
                <img src={u} alt={t("photoAlt", { n: i + 1 })} className="h-24 w-24 rounded-lg border border-border object-cover" />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {videos.length ? (
        <ul className="flex flex-col gap-2" aria-label={t("videos")}>
          {videos.map(({ url: u }, i) => (
            <li key={u}>
              <video src={u} controls preload="metadata" aria-label={t("videoAlt", { n: i + 1 })} className="max-h-72 w-full max-w-md rounded-lg border border-border bg-ink" />
              <a href={u} target="_blank" rel="noopener noreferrer" className="link text-sm">{t("openVideo", { n: i + 1 })}</a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
