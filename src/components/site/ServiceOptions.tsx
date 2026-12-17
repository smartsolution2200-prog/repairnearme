import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import Icon, { type IconName } from "./Icon";
import { SITE } from "@/lib/site";

// The four service options from spec section 4.
// Availability reflects what the booking system supports today: drop-off at
// every shop, home visits and collection only where the shop offers them,
// parcel service not built yet.
type Availability = "available" | "someShops" | "later";
const OPTIONS: { key: "dropoff" | "mobile" | "pickup" | "parcel"; icon: IconName; status: Availability }[] = [
  { key: "dropoff", icon: "store", status: "available" },
  { key: "mobile", icon: "technician", status: "someShops" },
  { key: "pickup", icon: "truck", status: "someShops" },
  { key: "parcel", icon: "parcel", status: "later" },
];
const BADGE: Record<Availability, string> = { available: "badge-success", someShops: "badge-info", later: "badge-warning" };

export async function ServiceOptions({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Services" });
  return (
    <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {OPTIONS.filter((o) => o.status !== "later" || SITE.publicDisplay.showComingLater).map(({ key, icon, status }) => (
        <li key={key} className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-6">
          <div className="flex items-start justify-between gap-2">
            <Icon name={icon} className="h-8 w-8 text-ink" />
            <span className={BADGE[status]}>{t(`status.${status}`)}</span>
          </div>
          <h3 className="text-lg font-semibold">{t(`${key}.title`)}</h3>
          <p className="text-sm leading-6 text-muted">{t(`${key}.body`)}</p>
        </li>
      ))}
    </ul>
  );
}
