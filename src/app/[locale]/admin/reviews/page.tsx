import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { setReviewHidden } from "@/lib/jobs/actions";
import { FormMessage } from "@/components/auth/FormParts";
import Stars from "@/components/reviews/Stars";

const FILTERS = ["all", "low", "hidden"] as const;
type Filter = (typeof FILTERS)[number];
const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";

type Row = {
  id: number;
  job_id: string;
  rating: number;
  comment: string | null;
  hidden: boolean;
  created_at: string;
  partner: { display_name: string } | { display_name: string }[] | null;
  job: { reference: string } | { reference: string }[] | null;
};

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/reviews">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminReviews" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminReviewsPage({ params, searchParams }: PageProps<"/[locale]/admin/reviews">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminReviews" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminReviews locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminReviews({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: non-admins get a 404. The database (RLS) checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminReviews" });
  const sp = await searchParams;
  const filter: Filter = FILTERS.includes(sp.show as Filter) ? (sp.show as Filter) : "all";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("partner_reviews")
    .select("id, job_id, rating, comment, hidden, created_at, partner:partners(display_name), job:repair_jobs(reference)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) console.error("admin reviews load failed", error.code);
  const all = ((data ?? []) as Row[]).map((r) => ({
    ...r,
    shop: one(r.partner)?.display_name ?? "",
    reference: one(r.job)?.reference ?? "",
  }));
  const matches = (f: Filter, r: (typeof all)[number]) => (f === "hidden" ? r.hidden : f === "low" ? r.rating <= 2 : true);
  const needle = q.toLocaleLowerCase(locale);
  const shown = all.filter(
    (r) =>
      matches(filter, r) &&
      (!needle || [r.shop, r.comment ?? "", r.reference].some((v) => v.toLocaleLowerCase(locale).includes(needle))),
  );
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {sp.done ? <FormMessage tone="success">{t(sp.done === "reviewHidden" ? "hiddenNotice" : "shownNotice")}</FormMessage> : null}
      {sp.error || error ? <FormMessage tone="error">{t("error")}</FormMessage> : null}

      <form role="search" action="" className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <input type="hidden" name="show" value={filter} />
        <div className="flex flex-1 flex-col gap-1.5">
          <label htmlFor="review-q" className="text-sm font-semibold">{t("searchLabel")}</label>
          <input id="review-q" name="q" type="search" defaultValue={q} className={INPUT} maxLength={100} />
        </div>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover">
          {t("search")}
        </button>
      </form>

      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={{ pathname: "/admin/reviews", query: q ? { show: f, q } : { show: f } }}
                aria-current={f === filter ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                  f === filter ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                }`}
              >
                {t(`filters.${f}`)} ({all.filter((r) => matches(f, r)).length})
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {shown.length === 0 ? (
        <p className="rounded-card border border-border p-6 text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-col gap-3 rounded-card border border-border p-5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold">{r.shop}</h2>
                <span>
                  <Stars value={r.rating} /> <span className="sr-only">{t("stars", { n: r.rating })}</span>
                  <span aria-hidden="true" className="text-sm text-muted"> {r.rating}/5</span>
                </span>
                <span className="text-sm text-muted">{date.format(new Date(r.created_at))}</span>
                {r.hidden ? (
                  <span className="rounded-full border border-danger px-3 py-0.5 text-sm font-semibold text-danger">{t("hiddenBadge")}</span>
                ) : null}
              </div>
              {r.comment ? <p className="whitespace-pre-line">{r.comment}</p> : <p className="text-muted">{t("noComment")}</p>}
              <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                <Link href={{ pathname: "/booking", query: { id: r.job_id } }} className="text-sm font-semibold text-primary underline"
                  aria-label={t("openBookingFor", { ref: r.reference })}>
                  {t("openBooking", { ref: r.reference })}
                </Link>
                <form action={setReviewHidden}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="jobId" value={r.job_id} />
                  <input type="hidden" name="reviewId" value={r.id} />
                  <input type="hidden" name="hidden" value={r.hidden ? "0" : "1"} />
                  <input type="hidden" name="back" value="admin" />
                  <input type="hidden" name="show" value={filter} />
                  <button type="submit" aria-label={t(r.hidden ? "showFor" : "hideFor", { shop: r.shop, ref: r.reference })}
                    className={`inline-flex min-h-11 items-center justify-center rounded-full border px-5 font-semibold ${
                      r.hidden ? "border-primary text-primary hover:bg-card" : "border-danger text-danger hover:bg-danger-soft"
                    }`}>
                    {t(r.hidden ? "show" : "hide")}
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">{t("note")}</p>
    </>
  );
}
