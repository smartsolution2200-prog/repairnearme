import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { categoryImageUrl } from "@/lib/catalogue";
import { createClient } from "@/lib/supabase/server";
import CategoryPictureForm from "@/components/admin/CategoryPictureForm";
import CategoryPicture from "@/components/site/CategoryPicture";
import { FormMessage } from "@/components/auth/FormParts";

type Row = { id: string; slug: string; name_da: string; name_en: string; icon: string; image_path: string | null };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/category-pictures">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminCategoryPictures" });
  return { title: t("title"), robots: { index: false } };
}

export default async function CategoryPicturesPage({ params }: PageProps<"/[locale]/admin/category-pictures">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<div className="h-96 rounded-card bg-card" />}>
        <Pictures locale={locale} />
      </Suspense>
    </div>
  );
}

async function Pictures({ locale }: { locale: Locale }) {
  await requireArea("admin", locale); // others get a 404; the database lets only admins write
  const t = await getTranslations({ locale, namespace: "AdminCategoryPictures" });
  const supabase = await createClient();
  const { data, error } = await supabase.from("main_categories").select("id, slug, name_da, name_en, icon, image_path").eq("active", true).order("sort_order");
  if (error) console.error("category pictures load failed", error.code);
  return (
    <>
      <p><Link href="/admin/catalogue" className="link text-sm">{t("back")}</Link></p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {error ? <FormMessage tone="error">{t("errors.generic")}</FormMessage> : null}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {((data ?? []) as Row[]).map((m) => {
          const name = locale === "da" ? m.name_da : m.name_en;
          return (
            <li key={m.id} className="surface flex min-w-0 items-start gap-4">
              <CategoryPicture slug={m.slug} icon={m.icon} image={m.image_path ? categoryImageUrl(m.image_path) : null} className="h-24 w-24 rounded-2xl" iconClass="h-10 w-10" />
              <div className="flex min-w-0 flex-col gap-2">
                <h2 className="hyphens-auto break-words font-semibold leading-6">{name}</h2>
                <CategoryPictureForm id={m.id} hasImage={Boolean(m.image_path)} texts={{
                  choose: t("choose"), replace: t("replace"), remove: t("remove"), removeFor: t("removeFor", { name }), working: t("working"),
                  saved: t("saved"), removed: t("removed"),
                  errors: { imageMissing: t("errors.imageMissing"), imageType: t("errors.imageType"), imageSize: t("errors.imageSize"), generic: t("errors.generic") },
                }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">{t("hint")}</p>
    </>
  );
}
