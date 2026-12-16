"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("ErrorPage");
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
      <div role="alert" className="flex flex-col items-start gap-4 rounded-[1.75rem] bg-card px-6 py-10 sm:px-10 sm:py-14">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-lg leading-8 text-muted">{t("body")}</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button type="button" onClick={reset} className="btn-primary">{t("retry")}</button>
          <Link href="/" className="btn-outline">{t("home")}</Link>
        </div>
      </div>
    </div>
  );
}
