import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import Icon from "@/components/site/Icon";

export default async function NotFound() {
  const t = await getTranslations("NotFound");
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center gap-5 px-4 py-20 text-center sm:px-6">
      <p className="font-display text-7xl font-extrabold text-primary">404</p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="max-w-md text-lg text-muted">{t("body")}</p>
      <div className="mt-2 flex flex-col gap-3 sm:flex-row">
        <Link href="/" className="btn-primary min-h-12 px-5">{t("home")}</Link>
        <Link href="/find-repair" className="btn-outline min-h-12 px-5">
          <Icon name="search" className="h-5 w-5" />
          {t("find")}
        </Link>
        <Link href="/track" className="btn-outline min-h-12 px-5">{t("track")}</Link>
      </div>
    </section>
  );
}
