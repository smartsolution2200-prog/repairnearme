import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { AUTHORISATIONS } from "@/lib/partners/authorisations";
import { CATALOGUE_KINDS, CATALOGUE_TABLE, type CatalogueKind } from "@/lib/admin/catalogue";
import { saveCatalogueItem, setCatalogueItemActive } from "@/lib/admin/catalogue-actions";
import { FormMessage } from "@/components/auth/FormParts";

const INPUT = "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground";
const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-card";
const NOTICES = ["added", "saved", "hidden", "shown"] as const;
const ERRORS = ["nameDa", "nameEn", "slug", "sortOrder", "slugTaken", "generic"] as const;

type Row = { id: string; slug: string; name_da: string; name_en: string; active: boolean; sort_order: number; main_id?: string; authorisation?: string | null; keywords?: string };
type Main = { id: string; name_da: string; name_en: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/catalogue">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminCatalogue" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminCataloguePage({ params, searchParams }: PageProps<"/[locale]/admin/catalogue">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminCatalogue" });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminCatalogue locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminCatalogue({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. RLS lets only admins write the catalogue.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminCatalogue" });
  const tt = await getTranslations({ locale, namespace: "Tasks" });
  const sp = await searchParams;
  const kind: CatalogueKind = CATALOGUE_KINDS.find((k) => k === sp.show) ?? "categories";
  const supabase = await createClient();
  const list = kind === "categories"
    ? supabase.from("service_categories").select("id, slug, name_da, name_en, active, sort_order, main_id, authorisation, keywords")
    : supabase.from(CATALOGUE_TABLE[kind]).select("id, slug, name_da, name_en, active, sort_order");
  const [{ data, error }, mainRows] = await Promise.all([
    list.order("active", { ascending: false }).order("sort_order").order("name_en"),
    supabase.from("main_categories").select("id, name_da, name_en").order("sort_order"),
  ]);
  const mains = (mainRows.data ?? []) as Main[];
  if (error) console.error("admin catalogue load failed", error.code);
  const everything = (data ?? []) as unknown as Row[];
  const main = mains.find((m) => m.id === sp.main) ?? mains[0];
  const rows = kind === "categories" ? everything.filter((r) => r.main_id === main?.id) : everything;
  const notice = NOTICES.find((n) => n === sp.done);
  const problem = ERRORS.find((e) => e === sp.error) ?? (sp.error ? "generic" : null);

  const fields = (r?: Row) => {
    const p = r ? `cat-${r.id}` : "cat-new";
    const f = (name: string, label: string, value: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${p}-${name}`} className="text-sm font-semibold">{label}</label>
        <input id={`${p}-${name}`} name={name} defaultValue={value} className={INPUT}
          aria-describedby={hint ? `${p}-${name}-hint` : undefined} {...props} />
        {hint ? <p id={`${p}-${name}-hint`} className="text-sm text-muted">{hint}</p> : null}
      </div>
    );
    return (
      <form action={saveCatalogueItem} className="flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="kind" value={kind} />
        {r ? <input type="hidden" name="id" value={r.id} /> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {f("nameDa", t("nameDa"), r?.name_da ?? "", { required: true, maxLength: 120, lang: "da" })}
          {f("nameEn", t("nameEn"), r?.name_en ?? "", { required: true, maxLength: 120, lang: "en" })}
          {r ? null : f("slug", t("slug"), "", { maxLength: 60, pattern: "[a-z0-9\\-]*", autoComplete: "off" }, t("slugHint"))}
          {f("sortOrder", t("sortOrder"), String(r?.sort_order ?? 0), { inputMode: "numeric", pattern: "-?[0-9]*", maxLength: 7 }, t("sortHint"))}
        </div>
        {kind === "categories" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${p}-main`} className="text-sm font-semibold">{t("main")}</label>
              <select id={`${p}-main`} name="mainId" defaultValue={r?.main_id ?? main?.id} className={INPUT}>
                {mains.map((m) => <option key={m.id} value={m.id}>{locale === "da" ? m.name_da : m.name_en}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${p}-auth`} className="text-sm font-semibold">{t("authorisation")}</label>
              <select id={`${p}-auth`} name="authorisation" defaultValue={r?.authorisation ?? ""} className={INPUT}>
                <option value="">{t("noAuthorisation")}</option>
                {AUTHORISATIONS.map((a) => <option key={a} value={a}>{tt(`authorisation.${a}`)}</option>)}
              </select>
            </div>
            {f("keywords", t("keywords"), r?.keywords ?? "", { maxLength: 500 }, t("keywordsHint"))}
            {r ? null : (
              <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                <input type="checkbox" name="deviceRepair" className="h-5 w-5 accent-[var(--primary)]" />{t("deviceRepair")}
              </label>
            )}
          </div>
        ) : null}
        <div>
          <button type="submit" className={BUTTON}>{t(r ? "save" : "add")}</button>
        </div>
      </form>
    );
  };

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      </p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      <p><Link href="/admin/category-pictures" className="font-semibold text-primary underline">{t("categoryPicturesLink")}</Link></p>
      <p><Link href="/admin/models" className="font-semibold text-primary underline">{t("modelPicturesLink")}</Link></p>
      {notice ? <FormMessage tone="success">{t(`notices.${notice}`)}</FormMessage> : null}
      {problem || error ? <FormMessage tone="error">{t(`errors.${problem ?? "generic"}`)}</FormMessage> : null}

      <nav aria-label={t("kindsLabel")}>
        <ul className="flex flex-wrap gap-2">
          {CATALOGUE_KINDS.map((k) => (
            <li key={k}>
              <Link href={{ pathname: "/admin/catalogue", query: { show: k } }} aria-current={k === kind ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                  k === kind ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                }`}>
                {t(`kinds.${k}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {kind === "categories" ? (
        <nav aria-label={t("main")}>
          <ul className="flex flex-wrap gap-2">
            {mains.map((m) => (
              <li key={m.id}>
                <Link href={{ pathname: "/admin/catalogue", query: { show: kind, main: m.id } }} aria-current={m.id === main?.id ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm ${m.id === main?.id ? "border-primary font-semibold text-primary" : "border-border hover:bg-card"}`}>
                  {locale === "da" ? m.name_da : m.name_en}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      {rows.length ? (
        <ul className="flex flex-col gap-2" aria-label={t(`kinds.${kind}`)}>
          {rows.map((r) => {
            const name = locale === "da" ? r.name_da : r.name_en;
            return (
              <li key={r.id} className="flex min-w-0 flex-col gap-2 rounded-card border border-border p-4">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="break-words font-semibold">{name}</span>
                  {r.active ? null : <span className="rounded-full border border-border px-2 text-sm">{t("hiddenBadge")}</span>}
                </p>
                <p className="break-words text-sm text-muted">
                  {t("rowLine", { da: r.name_da, en: r.name_en, slug: r.slug, order: r.sort_order })}
                </p>
                <div className="flex flex-col gap-2">
                  <details>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary">{t("edit", { name })}</summary>
                    <div className="pt-2">{fields(r)}</div>
                  </details>
                  <form action={setCatalogueItemActive}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="kind" value={kind} />
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="active" value={r.active ? "0" : "1"} />
                    <button type="submit" className={OUTLINE} aria-label={t(r.active ? "hideFor" : "showFor", { name })}>
                      {t(r.active ? "hide" : "show")}
                    </button>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card border border-border p-4 text-muted">{t("empty")}</p>
      )}

      <section aria-labelledby="catalogue-add" className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
        <h2 id="catalogue-add" className="text-lg font-semibold">{t(`addHeading.${kind}`)}</h2>
        {fields()}
      </section>
      <p className="text-sm text-muted">{t("note")}</p>
    </>
  );
}
