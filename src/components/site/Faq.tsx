import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";

type Item = { q: string; a: string };

/** Questions and answers from messages Faq.items, as open/close rows. */
export async function FaqList({ locale, limit }: { locale: Locale; limit?: number }) {
  const t = await getTranslations({ locale, namespace: "Faq" });
  const items = (t.raw("items") as Item[]).slice(0, limit);
  return (
    <ul className="flex flex-col gap-3">
      {items.map((i) => (
        <li key={i.q}>
          <details className="group rounded-card border border-border bg-background open:bg-card">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-semibold text-ink [&::-webkit-details-marker]:hidden">
              {i.q}
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-primary transition-transform group-open:rotate-45">
                <span className="text-xl leading-none">+</span>
              </span>
            </summary>
            <p className="px-5 pb-5 leading-7 text-muted">{i.a}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}

