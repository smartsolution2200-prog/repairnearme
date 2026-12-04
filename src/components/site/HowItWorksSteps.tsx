import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";

const STEPS = ["find", "choose", "repair", "back"] as const;

/** The four customer steps, as an ordered list. */
export async function HowItWorksSteps({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "HowItWorks" });
  return (
    <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {STEPS.map((key, i) => (
        <li key={key} className="flex flex-col gap-2 rounded-card border border-border p-6">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground"
          >
            {i + 1}
          </span>
          <h3 className="text-lg font-semibold">{t(`steps.${key}.title`)}</h3>
          <p className="text-sm leading-6 text-muted">{t(`steps.${key}.body`)}</p>
        </li>
      ))}
    </ol>
  );
}
