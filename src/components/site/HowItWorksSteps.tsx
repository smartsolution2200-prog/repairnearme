import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { SITE } from "@/lib/site";

type Step = { title: string; body: string; later?: string; href?: "/find-repair" | "/terms" | "/track"; link?: string };

/** The seven-step customer journey. Steps that are not built yet say so. */
export async function HowItWorksSteps({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "HowItWorks" });
  const steps = t.raw("journey") as Step[];
  return (
    <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} className="surface flex flex-col gap-2">
          <span aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-ink font-bold text-white">
            {i + 1}
          </span>
          <h3 className="text-lg font-semibold">{s.title}</h3>
          <p className="text-sm leading-6 text-muted">{s.body}</p>
          {s.later && SITE.publicDisplay.showComingLater ? <p className="badge-warning self-start">{s.later}</p> : null}
          {s.href && s.link ? <Link href={s.href} className="link mt-auto text-sm">{s.link}</Link> : null}
        </li>
      ))}
    </ol>
  );
}

type TaskStep = { title: string; body: string };

/** How a posted repair request moves: post, check, offers, pick, repair, done. Anchor #tasks is linked from the menu. */
export async function TaskSteps({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "HowItWorks" });
  const steps = t.raw("tasksJourney") as TaskStep[];
  return (
    <section id="tasks" aria-labelledby="tasks-heading" className="mt-12 scroll-mt-28">
      <h2 id="tasks-heading" className="text-2xl font-semibold">{t("tasksHeading")}</h2>
      <p className="mt-2 max-w-2xl text-muted">{t("tasksIntro")}</p>
      <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="surface flex flex-col gap-2">
            <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
              {i + 1}
            </span>
            <h3 className="text-lg font-semibold">{s.title}</h3>
            <p className="text-sm leading-6 text-muted">{s.body}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 flex flex-wrap gap-3">
        <Link href="/tasks" className="btn-primary">{t("tasksCta")}</Link>
        <Link href="/partner/tasks" className="link self-center">{t("tasksShopCta")}</Link>
      </p>
    </section>
  );
}
