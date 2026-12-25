import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { saveSettings } from "@/lib/admin/settings-actions";
import type { SettingKey } from "@/lib/site-settings";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/settings">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminSettings" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/settings">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminSettings">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

type SP = Promise<Record<string, string | string[] | undefined>>;
const INPUT = "min-h-11 rounded-lg border border-border bg-background px-3";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const t = await getTranslations({ locale, namespace: "AdminSettings" });
  const saved = (await searchParams).saved;
  const supabase = await createClient();
  const { data } = await supabase.from("site_settings").select("key, value");
  const v = Object.fromEntries((data ?? []).map((r) => [r.key as string, r.value as string])) as Record<string, string>;
  const keys: readonly SettingKey[] = ["bookings_paused", "support_email", "support_phone", "job_reply_hours", "job_step_hours", "task_match_km"];
  return (
    <>
      {saved ? <p role="status" className="rounded-card border border-border p-3 font-semibold">{saved === "1" ? t("saved") : t("failed")}</p> : null}
      <form action={saveSettings} className="flex flex-col gap-4 rounded-card border border-border p-4">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="back" value="settings" />
        {keys.map((k) => k === "bookings_paused" ? (
          <label key={k} className="flex min-h-11 items-center gap-2 font-semibold">
            <input type="hidden" name={k} value="" />
            <input type="checkbox" name={k} value="true" defaultChecked={v[k] === "true"} /> {t(`keys.${k}`)}
          </label>
        ) : (
          <label key={k} className="flex flex-col gap-1 text-sm font-semibold">{t(`keys.${k}`)}
            {k.startsWith("announcement") || k.startsWith("hero_subtitle")
              ? <textarea name={k} maxLength={500} rows={2} defaultValue={v[k] ?? ""} className={`${INPUT} py-2 font-normal`} />
              : k.startsWith("job_") || k === "task_match_km"
                ? <input name={k} type="number" inputMode="numeric" min={1} max={2000} step={1} defaultValue={v[k] ?? ""} className={`${INPUT} max-w-40 font-normal`} />
                : <input name={k} maxLength={500} defaultValue={v[k] ?? ""} className={`${INPUT} font-normal`} />}
          </label>
        ))}
        <p className="text-sm text-muted">{t("emptyKeepsDefault")}</p>
        <button type="submit" className={`${BTN} self-start`}>{t("save")}</button>
      </form>
    </>
  );
}
