import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import Icon, { type IconName } from "./Icon";

// The four service options from spec section 4.
const OPTIONS: { key: "dropoff" | "mobile" | "pickup" | "parcel"; icon: IconName }[] = [
  { key: "dropoff", icon: "store" },
  { key: "mobile", icon: "technician" },
  { key: "pickup", icon: "truck" },
  { key: "parcel", icon: "parcel" },
];

export async function ServiceOptions({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Services" });
  return (
    <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {OPTIONS.map(({ key, icon }) => (
        <li key={key} className="flex flex-col gap-3 rounded-card border border-border bg-card p-6">
          <Icon name={icon} className="h-8 w-8 text-primary" />
          <h3 className="text-lg font-semibold">{t(`${key}.title`)}</h3>
          <p className="text-sm leading-6 text-muted">{t(`${key}.body`)}</p>
        </li>
      ))}
    </ul>
  );
}
