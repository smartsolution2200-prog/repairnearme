import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { modelImageUrl } from "@/lib/catalogue";
import { removeModelImage, saveModelImage } from "@/lib/admin/model-images-actions";
import { FormMessage } from "@/components/auth/FormParts";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-card";
const NOTICES = ["saved", "removed"] as const;
const ERRORS = ["imageMissing", "imageType", "imageSize", "generic"] as const;
const PAGE = 1000;

type Brand = { id: string; slug: string; name: string };
type Model = { id: string; name: string; series: string | null; image_path: string | null };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/models">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminModels" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminModelsPage({ params, searchParams }: PageProps<"/[locale]/admin/models">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminModels" });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminModels locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminModels({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. Storage and table rules let only admins change pictures.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminModels" });
  const sp = await searchParams;
  const supabase = await createClient();
  const brandsRes = await supabase.from("brands").select("id, slug, name_da, name_en").eq("active", true).order("sort_order").order("name_en");
  const brands: Brand[] = ((brandsRes.data ?? []) as { id: string; slug: string; name_da: string; name_en: string }[])
    .map((b) => ({ id: b.id, slug: b.slug, name: locale === "da" ? b.name_da : b.name_en }));
  const brand = brands.find((b) => b.slug === sp.brand) ?? brands[0];
  const models: Model[] = [];
  let failed = Boolean(brandsRes.error);
  if (brand) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from("device_models").select("id, name, series, image_path")
        .eq("brand_id", brand.id).eq("active", true).order("sort_order").order("name").order("id").range(from, from + PAGE - 1);
      if (error) {
        console.error("admin models load failed", error.code);
        failed = true;
        break;
      }
      models.push(...(data as Model[]));
      if (data.length < PAGE) break;
    }
  }
  const notice = NOTICES.find((n) => n === sp.done);
  const problem = ERRORS.find((e) => e === sp.error) ?? (sp.error || failed ? "generic" : null);
  const withPicture = models.filter((m) => m.image_path).length;
  const series = [...new Set(models.map((m) => m.series ?? ""))];

  return (
    <>
      <p><Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link></p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {notice ? <FormMessage tone="success">{t(`notices.${notice}`)}</FormMessage> : null}
      {problem ? <FormMessage tone="error">{t(`errors.${problem}`)}</FormMessage> : null}

      <nav aria-label={t("brandsLabel")}>
        <ul className="flex flex-wrap gap-2">
          {brands.map((b) => (
            <li key={b.slug}>
              <Link href={{ pathname: "/admin/models", query: { brand: b.slug } }} aria-current={b.slug === brand?.slug ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                  b.slug === brand?.slug ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"}`}>
                {b.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {brand ? <p className="text-sm text-muted">{t("count", { total: models.length, done: withPicture })}</p> : null}
      {models.length ? series.map((s) => (
        <section key={s || "-"} aria-label={s || t("otherModels")} className="flex flex-col gap-2">
          {s ? <h2 className="text-lg font-semibold">{s}</h2> : null}
          <ul className="flex flex-col gap-2">
            {models.filter((m) => (m.series ?? "") === s).map((m) => {
              const p = `model-${m.id}`;
              return (
                <li key={m.id} id={p} className="flex min-w-0 flex-col gap-3 rounded-card border border-border p-4 sm:flex-row sm:items-center">
                  <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-card">
                    {m.image_path ? (
                      <Image src={modelImageUrl(m.image_path)} alt={t("pictureOf", { model: m.name })} width={80} height={80} unoptimized className="size-20 object-contain" />
                    ) : <span className="px-1 text-center text-xs text-muted">{t("noPicture")}</span>}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <p className="break-words font-semibold">{m.name}</p>
                    <form action={saveModelImage} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="brand" value={brand?.slug ?? ""} />
                      <input type="hidden" name="modelId" value={m.id} />
                      <div className="flex min-w-0 flex-col gap-1">
                        <label htmlFor={`${p}-image`} className="text-sm font-semibold">{t(m.image_path ? "replaceLabel" : "addLabel", { model: m.name })}</label>
                        <input id={`${p}-image`} name="image" type="file" accept="image/jpeg,image/png,image/webp" required
                          aria-describedby="models-file-hint" className="max-w-full text-sm file:mr-3 file:min-h-11 file:rounded-full file:border file:border-border file:bg-card file:px-4 file:font-semibold" />
                      </div>
                      <button type="submit" className={BUTTON} aria-label={t("uploadFor", { model: m.name })}>{t("upload")}</button>
                    </form>
                    {m.image_path ? (
                      <form action={removeModelImage}>
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="brand" value={brand?.slug ?? ""} />
                        <input type="hidden" name="modelId" value={m.id} />
                        <button type="submit" className={OUTLINE} aria-label={t("removeFor", { model: m.name })}>{t("remove")}</button>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )) : <p className="rounded-card border border-border p-4 text-muted">{t("empty")}</p>}
      <p id="models-file-hint" className="text-sm text-muted">{t("fileHint")}</p>
    </>
  );
}
