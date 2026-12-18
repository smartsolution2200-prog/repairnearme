import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { getBrands, getCategories, getPartnerProfile } from "@/lib/catalogue";
import { formatKr } from "@/lib/partners/services";
import { TASK_PHOTOS } from "@/lib/tasks/tasks";
import { acceptOffer, cancelTask, postTask } from "@/lib/tasks/actions";
import AgreementWith from "@/components/contracts/AgreementWith";
import TaskSummary, { TASK_SELECT, type TaskRow, taskPhotoUrls } from "@/components/tasks/TaskSummary";
import { FormMessage } from "@/components/auth/FormParts";

const INPUT = "field";
const LABEL = "text-sm font-semibold";

type Offer = { id: number; task_id: string; partner_id: string; amount_ore: number; note: string | null; status: string; created_at: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/tasks">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return { title: t("title"), description: t("intro") };
}

export default async function TasksPage({ params, searchParams }: PageProps<"/[locale]/tasks">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <p className="eyebrow">{t("eyebrow")}</p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      <ol className="grid gap-3 sm:grid-cols-4">
        {(["post", "review", "offers", "pick"] as const).map((s, i) => (
          <li key={s} className="surface-muted flex flex-col gap-1 !p-4 text-sm">
            <span className="font-semibold text-primary">{i + 1}.</span>
            <span>{t(`steps.${s}`)}</span>
          </li>
        ))}
      </ol>
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <CustomerTasks locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CustomerTasks({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "Tasks" });
  const sp = await searchParams;
  const result = await getUserAccess();
  if (!result) {
    const next = `/${locale}/tasks`;
    return (
      <section className="surface flex flex-col gap-3">
        <p>{t("signInFirst")}</p>
        <div className="flex flex-wrap gap-3">
          <Link href={{ pathname: "/login", query: { next } }} className="btn-primary">{t("login")}</Link>
          <Link href={{ pathname: "/signup", query: { next } }} className="btn-outline">{t("signup")}</Link>
        </div>
      </section>
    );
  }

  const supabase = await createClient();
  const [categories, brands, me, tasks] = await Promise.all([
    getCategories(locale),
    getBrands(locale),
    supabase.from("profiles").select("full_name, phone").eq("id", result.user.id).maybeSingle(),
    supabase.from("repair_tasks").select(TASK_SELECT).eq("customer_id", result.user.id).order("created_at", { ascending: false }).limit(50),
  ]);
  if (tasks.error) console.error("tasks load failed", tasks.error.code);
  const rows = (tasks.data ?? []) as unknown as TaskRow[];
  const offers = rows.length
    ? (((await supabase.from("repair_task_offers").select("id, task_id, partner_id, amount_ore, note, status, created_at")
        .in("task_id", rows.map((r) => r.id)).in("status", ["pending", "accepted"]).order("amount_ore")).data ?? []) as Offer[])
    : [];
  const shopIds = [...new Set(offers.map((o) => o.partner_id))];
  const shops = new Map(
    (await Promise.all(shopIds.map(async (id) => [id, await getPartnerProfile(id)] as const)))
      .map(([id, p]) => [id, p && p !== "missing" ? p.name : null]),
  );
  const photos = await taskPhotoUrls(rows);
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
  const error = typeof sp.error === "string" ? sp.error : "";
  const field = typeof sp.field === "string" ? sp.field : "";
  const done = typeof sp.done === "string" ? sp.done : "";
  const errorText = error === "fields" && ["category", "brand", "deviceModel", "description", "budget", "postcode"].includes(field)
    ? t(`errors.field.${field as "category"}`)
    : ["photos", "tooMany", "contact", "offerGone", "generic"].includes(error) ? t(`errors.${error as "photos"}`) : null;

  return (
    <>
      {errorText ? <FormMessage tone="error">{errorText}</FormMessage> : null}
      {done === "posted" || done === "cancelled" ? (
        <FormMessage tone="success">{t(`done.${done}`)}{sp.photos === "failed" ? ` ${t("done.photosFailed")}` : ""}</FormMessage>
      ) : null}

      <section aria-labelledby="post-heading" className="surface flex flex-col gap-4">
        <h2 id="post-heading" className="text-xl font-semibold">{t("form.heading")}</h2>
        <form action={postTask} className="flex flex-col gap-4">
          <input type="hidden" name="locale" value={locale} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="task-category" className={LABEL}>{t("form.category")}</label>
              <select id="task-category" name="category" required className={INPUT} defaultValue="">
                <option value="" disabled>{t("form.choose")}</option>
                {(categories ?? []).map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="task-brand" className={LABEL}>{t("form.brand")}</label>
              <select id="task-brand" name="brand" className={INPUT} defaultValue="">
                <option value="">{t("form.brandAny")}</option>
                {(brands ?? []).map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="task-model" className={LABEL}>{t("form.deviceModel")}</label>
            <input id="task-model" name="deviceModel" required minLength={2} maxLength={100} placeholder={t("form.deviceModelHint")} className={INPUT} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="task-description" className={LABEL}>{t("form.description")}</label>
            <textarea id="task-description" name="description" required minLength={20} maxLength={2000} rows={5}
              aria-describedby="task-description-hint" className={`${INPUT} py-2`} />
            <p id="task-description-hint" className="text-sm text-muted">{t("form.descriptionHint")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="task-budget" className={LABEL}>{t("form.budget")}</label>
              <input id="task-budget" name="budget" inputMode="decimal" maxLength={12} aria-describedby="task-budget-hint" className={INPUT} />
              <p id="task-budget-hint" className="text-sm text-muted">{t("form.budgetHint")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="task-postcode" className={LABEL}>{t("form.postcode")}</label>
              <input id="task-postcode" name="postcode" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} aria-describedby="task-postcode-hint" className={INPUT} />
              <p id="task-postcode-hint" className="text-sm text-muted">{t("form.postcodeHint")}</p>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="task-photos" className={LABEL}>{t("form.photos", { n: TASK_PHOTOS })}</label>
            <input id="task-photos" name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="task-photos-hint" className="text-sm" />
            <p id="task-photos-hint" className="text-sm text-muted">{t("form.photosHint", { n: TASK_PHOTOS })}</p>
          </div>
          <p className="alert-info">{t("form.reviewNote")}</p>
          <div><button type="submit" className="btn-primary">{t("form.submit")}</button></div>
        </form>
      </section>

      <section aria-labelledby="mine-heading" className="flex flex-col gap-4">
        <h2 id="mine-heading" className="text-xl font-semibold">{t("mine")}</h2>
        {rows.length === 0 ? <p className="surface-muted text-muted">{t("noTasks")}</p> : null}
        <ul className="flex flex-col gap-4">
          {rows.map((task) => {
            const list = offers.filter((o) => o.task_id === task.id);
            return (
              <li key={task.id} className="surface flex flex-col gap-4">
                <TaskSummary task={task} locale={locale} photos={photos} />
                {task.status === "rejected" && task.review_note ? <p className="alert-warning">{t("reviewNote", { note: task.review_note })}</p> : null}
                {task.status === "pending_review" ? <p className="text-sm text-muted">{t("waitingReview")}</p> : null}
                {task.status === "assigned" && task.job_id ? (
                  <p><Link href={{ pathname: "/booking", query: { id: task.job_id } }} className="link font-semibold">{t("openBooking")}</Link></p>
                ) : null}
                {task.status === "open" ? (
                  <div className="flex flex-col gap-3">
                    <h3 className="font-semibold">{t("offers", { n: list.length })}</h3>
                    {list.length === 0 ? <p className="text-sm text-muted">{t("noOffers")}</p> : null}
                    <ul className="flex flex-col gap-3">
                      {list.map((o) => (
                        <li key={o.id} className="surface-muted flex flex-col gap-2 !p-4">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="text-lg font-semibold">{formatKr(o.amount_ore, locale)}</span>
                            {task.budget_ore !== null && o.amount_ore === task.budget_ore ? <span className="badge-success">{t("matchesBudget")}</span> : null}
                            <span className="text-sm text-muted">
                              {shops.get(o.partner_id) ? (
                                <Link href={{ pathname: "/repair-shop", query: { id: o.partner_id } }} className="link">{shops.get(o.partner_id)}</Link>
                              ) : t("shop")}
                              {" · "}{date.format(new Date(o.created_at))}
                            </span>
                          </p>
                          {o.note ? <p className="whitespace-pre-line text-sm">{o.note}</p> : null}
                          <details>
                            <summary className="cursor-pointer font-semibold text-primary">{t("pick")}</summary>
                            <form action={acceptOffer} className="mt-3 flex flex-col gap-3">
                              <input type="hidden" name="locale" value={locale} />
                              <input type="hidden" name="offerId" value={o.id} />
                              <div className="grid gap-3 sm:grid-cols-2">
                                <div className="flex flex-col gap-1.5">
                                  <label htmlFor={`name-${o.id}`} className={LABEL}>{t("contactName")}</label>
                                  <input id={`name-${o.id}`} name="contactName" required maxLength={200} defaultValue={(me.data?.full_name as string | null) ?? ""} className={INPUT} />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                  <label htmlFor={`phone-${o.id}`} className={LABEL}>{t("contactPhone")}</label>
                                  <input id={`phone-${o.id}`} name="contactPhone" type="tel" required minLength={6} maxLength={32} defaultValue={(me.data?.phone as string | null) ?? ""} className={INPUT} />
                                </div>
                              </div>
                              <AgreementWith partnerId={o.partner_id} shop={shops.get(o.partner_id) ?? t("shop")} locale={locale} />
                              <p className="text-sm text-muted">{t("pickNote")}</p>
                              <div><button type="submit" className="btn-primary">{t("pickButton", { price: formatKr(o.amount_ore, locale) })}</button></div>
                            </form>
                          </details>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {task.status === "pending_review" || task.status === "open" ? (
                  <form action={cancelTask}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="taskId" value={task.id} />
                    <button type="submit" className="btn-outline">{t("cancel")}</button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
