import { getTranslations } from "next-intl/server";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { toLocale } from "@/lib/auth/redirects";
import { getPhotoCredits } from "@/lib/catalogue";

export function generateMetadata({ params }: PageProps<"/[locale]/photo-credits">) {
  return infoPageMetadata(params, "photoCredits");
}

export default async function Page({ params }: PageProps<"/[locale]/photo-credits">) {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Pages.photoCredits" });
  const credits = await getPhotoCredits(locale);
  return (
    <InfoPage params={params} pageKey="photoCredits">
      {credits === null ? (
        <p className="alert-warning">{t("failed")}</p>
      ) : credits.length === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <div tabIndex={0} role="region" aria-label={t("title")} className="overflow-x-auto rounded-card border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-card">
              <tr>
                <th scope="col" className="p-3 font-semibold">{t("model")}</th>
                <th scope="col" className="p-3 font-semibold">{t("author")}</th>
                <th scope="col" className="p-3 font-semibold">{t("license")}</th>
                <th scope="col" className="p-3 font-semibold">{t("source")}</th>
              </tr>
            </thead>
            <tbody>
              {credits.map((c) => (
                <tr key={`${c.brand}/${c.model}`} className="border-t border-border align-top">
                  <td className="p-3">{c.brand} {c.model}</td>
                  <td className="p-3 break-words">{c.author}</td>
                  <td className="p-3">{c.license ?? ""}</td>
                  <td className="p-3">
                    {c.sourceUrl ? (
                      <a href={c.sourceUrl} rel="noopener noreferrer nofollow" target="_blank" className="link">
                        {t("open")}<span className="sr-only">: {c.brand} {c.model}</span>
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </InfoPage>
  );
}
