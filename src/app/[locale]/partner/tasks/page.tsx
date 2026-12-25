import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { sendOffer, withdrawOffer } from "@/lib/tasks/actions";
import TaskSummary, { TASK_SELECT, type TaskRow, taskPhotoUrls } from "@/components/tasks/TaskSummary";
import { FormMessage } from "@/components/auth/FormParts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LABEL = "text-sm font-semibold";

type Offer = { id: number; task_id: string; amount_ore: number; note: string | null; status: "pending" | "accepted" | "declined" | "withdrawn"; created_at: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/partner/tasks">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return { title: t("shopTitle"), robots: { index: false } };
}

export default async function PartnerTasksPage({ params, searchParams }: PageProps<"/[locale]/partner/tasks">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <ShopTasks locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ShopTasks({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const partnerId = typeof sp.id === "string" ? sp.id : "";
  const result = await getUserAccess();
  if (!result) {
    return redirect({ href: { pathname: "/login", query: { next: `/${locale}/partner/tasks?id=${partnerId}` } }, locale });
  }
  // From the menu (no shop chosen): open the first approved shop, or explain how to join.
  if (!partnerId) {
    const first = result.access.partners.find((p) => p.status === "approved") ?? result.access.partners[0];
    return first
      ? redirect({ href: { pathname: "/partner/tasks", query: { id: first.partnerId } }, locale })
      : redirect({ href: "/become-partner", locale });
  }
  const membership = UUID.test(partnerId) ? result.access.partners.find((p) => p.partnerId === partnerId) : undefined;
  if (!membership) notFound();
  const t = await getTranslations({ locale, namespace: "Tasks" });
  const header = (
    <>
      <p><Link href="/partner" className="text-sm font-semibold text-primary underline">{t("backToPartner")}</Link></p>
      <h1 className="page-title">{t("shopTitle")}</h1>
    </>
  );
  if (membership.status !== "approved") return (<>{header}<p className="text-muted">{t("shopNotApproved")}</p></>);
  const canOffer = membership.role !== "technician";

  const supabase = await createClient();
  const [me, matches, tasks, mine, areas] = await Promise.all([
    supabase.from("partners").select("offers_dropoff, offers_pickup, offers_home_visit").eq("id", partnerId).maybeSingle(),
    // This professional's own list: their repairs, ways of working and area.
    supabase.rpc("partner_open_tasks", { p_partner_id: partnerId }),
    supabase.from("repair_tasks").select(TASK_SELECT).order("created_at", { ascending: false }).limit(300),
    supabase.from("repair_task_offers").select("id, task_id, amount_ore, note, status, created_at").eq("partner_id", partnerId).order("id", { ascending: false }).limit(300),
    supabase.from("service_areas").select("partner_id", { count: "exact", head: true }).eq("partner_id", partnerId).eq("active", true),
  ]);
  if (tasks.error) console.error("shop tasks load failed", tasks.error.code);
  if (matches.error) console.error("matching requests load failed", matches.error.code);
  const missing = new Map(((matches.data ?? []) as { task_id: string; missing_authorisation: string | null }[]).map((m) => [m.task_id, m.missing_authorisation]));
  const rows = (tasks.data ?? []) as unknown as TaskRow[];
  const offers = (mine.data ?? []) as Offer[];
  const works = { dropoff: me.data?.offers_dropoff, pickup: me.data?.offers_pickup, home_visit: me.data?.offers_home_visit };
  // The latest offer from this shop per task.
  const latest = new Map<string, Offer>();
  for (const o of offers) if (!latest.has(o.task_id)) latest.set(o.task_id, o);
  const now = new Date();
  const open = rows.filter((r) => r.status === "open" && r.open_until && new Date(r.open_until) > now && (missing.has(r.id) || latest.has(r.id)));
  const closed = rows.filter((r) => !open.includes(r) && latest.has(r.id));
  const photos = await taskPhotoUrls([...open, ...closed]);
  const error = typeof sp.error === "string" && ["price", "taskGone", "authorisation", "generic"].includes(sp.error) ? sp.error : "";
  const done = typeof sp.done === "string" && ["sent", "withdrawn"].includes(sp.done) ? sp.done : "";

  return (
    <>
      {header}
      <p className="text-muted">{t("shopIntro", { shop: membership.displayName })}</p>
      {!canOffer ? <p className="alert-info">{t("ownersOnly")}</p> : null}
      {error ? <FormMessage tone="error">{t(`shopErrors.${error as "price"}`)}</FormMessage> : null}
      {done ? <FormMessage tone="success">{t(`shopDone.${done as "sent"}`)}</FormMessage> : null}

      <section aria-labelledby="open-heading" className="flex flex-col gap-4">
        <h2 id="open-heading" className="text-xl font-semibold">{t("openTasks", { n: open.length })}</h2>
        {open.length === 0 ? <p className="surface-muted text-muted">{t("noOpenTasks")}</p> : null}
        {!areas.error && areas.count === 0 ? (
          <p className="alert-warning">
            {t("noAreaWarning")}{" "}
            <Link href={{ pathname: "/partner/settings", query: { id: partnerId } }} className="link">{t("matchArea")}</Link>
          </p>
        ) : null}
        <p className="text-sm text-muted">
          {t("matchNote")}{" "}
          <Link href={{ pathname: "/partner/services", query: { id: partnerId } }} className="link">{t("matchServices")}</Link>{" · "}
          <Link href={{ pathname: "/partner/settings", query: { id: partnerId } }} className="link">{t("matchArea")}</Link>
        </p>
        <ul className="flex flex-col gap-4">
          {open.map((task) => {
            const my = latest.get(task.id);
            const needs = missing.get(task.id);
            const ways = task.service_types.filter((s) => works[s]);
            const live = my?.status === "pending" ? my : undefined;
            return (
              <li key={task.id} className="surface flex flex-col gap-4">
                <TaskSummary task={task} locale={locale} photos={photos} />
                {live ? (
                  <div className="alert-success flex flex-col gap-2">
                    <p>{t("yourOffer", { price: formatKr(live.amount_ore, locale) })}</p>
                    {canOffer ? (
                      <form action={withdrawOffer}>
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="partnerId" value={partnerId} />
                        <input type="hidden" name="offerId" value={live.id} />
                        <button type="submit" className="btn-outline">{t("withdraw")}</button>
                      </form>
                    ) : null}
                  </div>
                ) : null}
                {canOffer && needs ? (
                  <p className="alert-warning">
                    {t("needsAuthorisation", { kind: t(`authorisation.${needs as "el"}`) })}{" "}
                    <Link href={{ pathname: "/partner/services", query: { id: partnerId }, hash: "authorisations" }} className="link">{t("addAuthorisation")}</Link>
                  </p>
                ) : null}
                {canOffer && !needs ? (
                  <form action={sendOffer} className="flex flex-col gap-3 border-t border-border pt-4">
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="partnerId" value={partnerId} />
                    <input type="hidden" name="taskId" value={task.id} />
                    <fieldset className="flex flex-col gap-2">
                      <legend className="mb-1 font-semibold">{live ? t("changeOffer") : t("makeOffer")}</legend>
                      {task.budget_ore !== null ? (
                        <label className="flex min-h-11 items-center gap-2">
                          <input type="radio" name="choice" value="accept" defaultChecked className="h-5 w-5" />
                          {t("acceptBudget", { price: formatKr(task.budget_ore, locale) })}
                        </label>
                      ) : null}
                      <label className="flex min-h-11 items-center gap-2">
                        <input type="radio" name="choice" value="price" defaultChecked={task.budget_ore === null} className="h-5 w-5" />
                        {t("ownPrice")}
                      </label>
                    </fieldset>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <label htmlFor={`price-${task.id}`} className={LABEL}>{t("priceLabel")}</label>
                        <input id={`price-${task.id}`} name="price" inputMode="decimal" maxLength={12} className="field" />
                      </div>
                      {ways.length > 1 ? (
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor={`type-${task.id}`} className={LABEL}>{t("offerServiceType")}</label>
                          <select id={`type-${task.id}`} name="serviceType" className="field">
                            {ways.map((s) => <option key={s} value={s}>{t(`serviceTypes.${s}`)}</option>)}
                          </select>
                        </div>
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor={`note-${task.id}`} className={LABEL}>{t("noteLabel")}</label>
                      <textarea id={`note-${task.id}`} name="note" maxLength={1000} rows={3} placeholder={t("noteHint")} className="field py-2" />
                    </div>
                    <div><button type="submit" className="btn-primary">{t("sendOffer")}</button></div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {closed.length ? (
        <section aria-labelledby="closed-heading" className="flex flex-col gap-4">
          <h2 id="closed-heading" className="text-xl font-semibold">{t("closedTasks")}</h2>
          <ul className="flex flex-col gap-3">
            {closed.map((task) => {
              const my = latest.get(task.id)!;
              return (
                <li key={task.id} className="surface-muted flex flex-col gap-2">
                  <TaskSummary task={task} locale={locale} photos={photos} />
                  <p className="font-semibold">
                    {my.status === "accepted" ? t("offerPicked", { price: formatKr(my.amount_ore, locale) }) : t("offerNotPicked")}
                  </p>
                  {my.status === "accepted" && task.job_id ? (
                    <p><Link href={{ pathname: "/booking", query: { id: task.job_id } }} className="link font-semibold">{t("openBooking")}</Link></p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
