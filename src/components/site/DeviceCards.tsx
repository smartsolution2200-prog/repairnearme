import { getTranslations } from "next-intl/server";
import { toneFor } from "@/lib/category-colors";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { getBrands, getDeviceTypes, getModelImages, getModels } from "@/lib/catalogue";
import { groupModels, type DeviceGroup } from "@/lib/catalogue-groups";
import Icon from "./Icon";

/** All device groups, in catalogue order (shared with the home page). */
export async function getDeviceGroups(locale: Locale): Promise<DeviceGroup[]> {
  const [models, images, brands, types] = await Promise.all([getModels(), getModelImages(), getBrands(locale), getDeviceTypes(locale)]);
  return groupModels(
    models ?? [],
    images,
    new Map((brands ?? []).map((b) => [b.slug, b.name])),
    new Map((types ?? []).map((d) => [d.slug, d.name])),
  );
}

/** Big device cards with picture and arrow (also used on the home page). */
export async function DeviceCards({ groups, locale, limit }: { groups: DeviceGroup[]; locale: Locale; limit?: number }) {
  const t = await getTranslations({ locale, namespace: "Devices" });
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
      {groups.slice(0, limit).map((g) => (
        <li key={g.key}>
          <Link
            href={{ pathname: "/devices", query: { group: g.key } }}
            className="group flex h-full flex-col overflow-hidden rounded-card border border-border bg-background transition hover:-translate-y-0.5 hover:border-primary hover:shadow-xl"
          >
            <span className="flex h-36 items-center justify-center border-b border-border bg-white sm:h-48">
              {g.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={g.image} alt="" width={160} height={160} loading="lazy" className="h-28 w-28 object-contain transition group-hover:scale-105 sm:h-40 sm:w-40" />
              ) : (
                <Icon name="phone" className={`h-14 w-14 ${toneFor(g.key).icon}`} />
              )}
            </span>
            <span className="flex items-end justify-between gap-2 p-4 sm:p-5">
              <span>
                <span className="block font-display text-lg font-bold text-ink sm:text-2xl">{g.label}</span>
                <span className="block text-sm text-muted">{t("seeRepairs")}</span>
              </span>
              <Icon name="arrowRight" className="h-6 w-6 shrink-0 text-primary transition group-hover:translate-x-1" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

