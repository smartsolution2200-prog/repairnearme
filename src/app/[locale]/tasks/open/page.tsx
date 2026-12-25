import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { OpenTaskCard, loadOpenTasks } from "@/components/tasks/OpenTasks";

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
  const tasks = await loadOpenTasks(100);
  if (!tasks) return <p className="alert-warning">{t("notAvailable")}</p>;
  if (!tasks.length) return <p className="surface text-muted">{t("empty")}</p>;
  return (
    <>
      <p className="text-sm font-semibold">{t("count", { count: tasks.length })}</p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tasks.map((task) => <OpenTaskCard key={task.id} task={task} locale={locale} />)}
      </ul>
      <p className="text-sm text-muted">{t("privacy")}</p>
    </>
  );
}
