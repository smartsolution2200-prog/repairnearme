import { getTranslations } from "next-intl/server";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { toLocale } from "@/lib/auth/redirects";
import { getPhotoCredits } from "@/lib/catalogue";

export function generateMetadata({ params }: PageProps<"/[locale]/photo-credits">) {
  return infoPageMetadata(params, "photoCredits");
}

/** "Apple / iPhone" + "iPad 10.2" -> "Apple iPad 10.2". */
const deviceName = (brand: string, model: string) => `${brand.split(" / ")[0]} ${model}`.trim();

/** "CC BY-SA 4.0" -> the licence text at Creative Commons; null for anything else. */
function licenceUrl(license: string | null): string | null {
  const cc = license?.match(/^CC (BY(?:-SA)?) (\d\.\d)$/i);
  if (cc) return `https://creativecommons.org/licenses/${cc[1].toLowerCase()}/${cc[2]}/`;
  return license?.toUpperCase().startsWith("CC0") ? "https://creativecommons.org/publicdomain/zero/1.0/" : null;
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
        <div tabIndex={0} role="region" aria-label={t("title")} className="relative overflow-x-auto rounded-card border border-border">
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
                  <td className="p-3">{deviceName(c.brand, c.model)}</td>
                  <td className="p-3 break-words">{c.author}</td>
                  <td className="p-3">
                    {licenceUrl(c.license) ? (
                      <a href={licenceUrl(c.license)!} rel="noopener noreferrer nofollow" target="_blank" className="link">{c.license}</a>
                    ) : c.license ?? ""}
                  </td>
                  <td className="p-3">
                    {c.sourceUrl ? (
                      <a href={c.sourceUrl} rel="noopener noreferrer nofollow" target="_blank" className="link">
                        {t("open")}<span className="sr-only">: {deviceName(c.brand, c.model)}</span>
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
