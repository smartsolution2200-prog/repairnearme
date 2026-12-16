import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import Icon from "@/components/site/Icon";

export default function NotFound() {
  const t = useTranslations("NotFound");
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
      <div className="flex flex-col items-start gap-4 rounded-[1.75rem] bg-card px-6 py-10 sm:px-10 sm:py-14">
        <p className="font-display text-6xl font-extrabold text-primary" aria-hidden="true">404</p>
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-lg leading-8 text-muted">{t("body")}</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Link href="/" className="btn-primary">{t("home")}</Link>
          <Link href="/find-repair" className="btn-outline">
            <Icon name="search" className="h-5 w-5" />
            {t("find")}
          </Link>
          <Link href="/contact" className="btn-outline">{t("contact")}</Link>
        </div>
      </div>
    </div>
  );
}
