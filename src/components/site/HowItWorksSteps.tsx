import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

type Step = { title: string; body: string; later?: string; href?: "/find-repair" | "/terms" | "/track"; link?: string };

/** The seven-step customer journey. Steps that are not built yet say so. */
export async function HowItWorksSteps({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "HowItWorks" });
  const steps = t.raw("journey") as Step[];
  return (
    <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} className="flex flex-col gap-2 rounded-card border border-border p-6">
          <span aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
            {i + 1}
          </span>
          <h3 className="text-lg font-semibold">{s.title}</h3>
          <p className="text-sm leading-6 text-muted">{s.body}</p>
          {s.later ? <p className="badge-warning self-start">{s.later}</p> : null}
          {s.href && s.link ? <Link href={s.href} className="link mt-auto text-sm">{s.link}</Link> : null}
        </li>
      ))}
    </ol>
  );
}
