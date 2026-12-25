import { Suspense } from "react";
import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { getBrands, getMainCategories, getPartnerProfile, getRatings } from "@/lib/catalogue";
import { formatKr } from "@/lib/partners/services";
import type { ServiceType } from "@/lib/tasks/tasks";
import { acceptOffer, cancelTask } from "@/lib/tasks/actions";
import AgreementWith from "@/components/contracts/AgreementWith";
import TaskSummary, { TASK_SELECT, type TaskRow, taskPhotoUrls } from "@/components/tasks/TaskSummary";
import RequestForm from "@/components/tasks/RequestForm";
import Stars from "@/components/reviews/Stars";
import { FormMessage } from "@/components/auth/FormParts";

const INPUT = "field";
const LABEL = "text-sm font-semibold";

type Offer = { id: number; task_id: string; partner_id: string; amount_ore: number; note: string | null; status: string; created_at: string; service_type: ServiceType };

export async function generateMetadata({ params }: PageProps<"/[locale]/tasks">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Tasks" });
  return { title: t("title"), description: t("intro"), ...pageAddress(locale, "/tasks") };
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
  const ts = await getTranslations({ locale, namespace: "Search" });
  const sp = await searchParams;
  const slug = (v: unknown) => (typeof v === "string" && /^[a-z0-9-]{1,60}$/.test(v) ? v : "");
  const category = slug(sp.category);
  const result = await getUserAccess();
  if (!result) {
    const keep = new URLSearchParams({ ...(category ? { category } : {}), ...(slug(sp.main) ? { main: slug(sp.main) } : {}) }).toString();
    const next = `/${locale}/tasks${keep ? `?${keep}` : ""}`;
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
  const [mains, brands, me, tasks] = await Promise.all([
    getMainCategories(locale),
    getBrands(locale),
    supabase.from("profiles").select("full_name, phone").eq("id", result.user.id).maybeSingle(),
    supabase.from("repair_tasks").select(TASK_SELECT).eq("customer_id", result.user.id).order("created_at", { ascending: false }).limit(50),
  ]);
  if (tasks.error) console.error("tasks load failed", tasks.error.code);
  const rows = (tasks.data ?? []) as unknown as TaskRow[];
  const offers = rows.length
    ? (((await supabase.from("repair_task_offers").select("id, task_id, partner_id, amount_ore, note, status, created_at, service_type")
        .in("task_id", rows.map((r) => r.id)).in("status", ["pending", "accepted"]).order("amount_ore")).data ?? []) as Offer[])
    : [];
  const shopIds = [...new Set(offers.map((o) => o.partner_id))];
  const shops = new Map(
    (await Promise.all(shopIds.map(async (id) => [id, await getPartnerProfile(id)] as const)))
      .map(([id, p]) => [id, p && p !== "missing" ? p.name : null]),
  );
  const [photos, ratings, checked, messages] = await Promise.all([
    taskPhotoUrls(rows),
    getRatings(shopIds),
    shopIds.length ? supabase.rpc("partner_approved_authorisations", { p_partner_ids: shopIds }) : Promise.resolve({ data: [] }),
    getMessages(),
  ]);
  const authorisations = (checked.data ?? []) as { partner_id: string; kind: string }[];
  const { form, camera, errors, details, detailHints, options, serviceTypes, urgency } = messages.Tasks;
  const formTexts = { form, camera, errors, details, detailHints, options, serviceTypes, urgency };
  const picked = mains?.find((m) => m.subs.some((c) => c.slug === category)) ?? mains?.find((m) => m.slug === slug(sp.main));
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
  const error = typeof sp.error === "string" ? sp.error : "";
  const done = typeof sp.done === "string" ? sp.done : "";
  const errorText = ["contact", "address", "offerGone", "generic"].includes(error) ? t(`errors.${error as "contact"}`) : null;

  return (
    <>
      {errorText ? <FormMessage tone="error">{errorText}</FormMessage> : null}
      {done === "posted" || done === "cancelled" ? (
        <FormMessage tone="success">{t(`done.${done}`)}{sp.photos === "failed" ? ` ${t("done.photosFailed")}` : ""}</FormMessage>
      ) : null}

      <section aria-labelledby="post-heading" className="surface flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="post-heading" className="text-xl font-semibold">{t("form.heading")}</h2>
          <span className="badge-success">{t("form.free")}</span>
        </div>
        {mains ? (
          <NextIntlClientProvider messages={{ Tasks: formTexts }}>
            <RequestForm
              mains={mains.map((m) => ({ slug: m.slug, name: m.name, formKind: m.formKind, subs: m.subs.map(({ slug, name }) => ({ slug, name })) }))}
              brands={brands ?? []}
              main={picked?.slug ?? ""}
              category={category}
              today={new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen" }).format(new Date())}
            />
          </NextIntlClientProvider>
        ) : <p role="alert" className="alert-warning">{t("errors.generic")}</p>}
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
                          <p className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="badge-info">{t(`serviceTypes.${o.service_type}`)}</span>
                            {authorisations.filter((a) => a.partner_id === o.partner_id).map((a) => (
                              <span key={a.kind} className="badge-success">{t("authorised", { kind: t(`authorisation.${a.kind as "el"}`) })}</span>
                            ))}
                            {ratings?.get(o.partner_id) ? (
                              <><Stars value={ratings.get(o.partner_id)!.average} /><span>{ts("rating", { average: ratings.get(o.partner_id)!.average.toLocaleString(locale === "da" ? "da-DK" : "en-GB"), count: ratings.get(o.partner_id)!.count })}</span></>
                            ) : <span className="text-muted">{ts("noReviews")}</span>}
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
                              {o.service_type !== "dropoff" ? (
                                <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                                  {([["street", 200, "", "address-line1"], ["postcode", 4, task.postcode ?? "", "postal-code"], ["city", 100, task.city ?? "", "address-level2"]] as const).map(([k, max, value, auto]) => (
                                    <div key={k} className="flex flex-col gap-1.5">
                                      <label htmlFor={`${k}-${o.id}`} className={LABEL}>{t(`address.${k}`)}</label>
                                      <input id={`${k}-${o.id}`} name={k} required maxLength={max} defaultValue={value} autoComplete={auto}
                                        pattern={k === "postcode" ? "[0-9]{4}" : undefined} className={INPUT} />
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                              <AgreementWith partnerId={o.partner_id} shop={shops.get(o.partner_id) ?? t("shop")} locale={locale} />
                              <p className="text-sm text-muted">{t(o.service_type === "dropoff" ? "pickNote" : "pickNoteAway")}</p>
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
