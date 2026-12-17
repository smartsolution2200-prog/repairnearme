import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { saveDiscount } from "@/lib/admin/settings-actions";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/discounts">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminDiscounts" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/discounts">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminDiscounts">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

type SP = Promise<Record<string, string | string[] | undefined>>;
const INPUT = "min-h-11 rounded-lg border border-border bg-background px-3";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";

type Row = { id: string; code: string; percent_bp: number; valid_until: string | null; max_uses: number | null; uses: number; active: boolean; note: string | null };

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const t = await getTranslations({ locale, namespace: "AdminDiscounts" });
  const saved = (await searchParams).saved;
  const supabase = await createClient();
  const { data } = await supabase.from("discount_codes").select("id, code, percent_bp, valid_until, max_uses, uses, active, note").order("created_at", { ascending: false });
  const rows = (data ?? []) as Row[];
  const form = (r?: Row) => (
    <form action={saveDiscount} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="locale" value={locale} />
      {r ? <input type="hidden" name="id" value={r.id} /> : null}
      <label className="flex flex-col gap-1 text-sm font-semibold">{t("code")}
        <input name="code" required defaultValue={r?.code} pattern="[A-Za-z0-9\-]{3,30}" className={`${INPUT} uppercase`} /></label>
      <label className="flex flex-col gap-1 text-sm font-semibold">{t("percent")}
        <input name="percent" required inputMode="decimal" defaultValue={r ? r.percent_bp / 100 : ""} className={`${INPUT} w-24`} /></label>
      <label className="flex flex-col gap-1 text-sm font-semibold">{t("validUntil")}
        <input name="validUntil" type="date" defaultValue={r?.valid_until ?? ""} className={INPUT} /></label>
      <label className="flex flex-col gap-1 text-sm font-semibold">{t("maxUses")}
        <input name="maxUses" type="number" min={1} defaultValue={r?.max_uses ?? ""} className={`${INPUT} w-24`} /></label>
      <label className="flex flex-col gap-1 text-sm font-semibold">{t("note")}
        <input name="note" maxLength={200} defaultValue={r?.note ?? ""} className={INPUT} /></label>
      <label className="flex flex-col gap-1 text-sm font-semibold">{t("status")}
        <select name="active" defaultValue={r?.active === false ? "false" : "true"} className={INPUT}>
          <option value="true">{t("active")}</option><option value="false">{t("inactive")}</option>
        </select></label>
      <button type="submit" className={BTN}>{r ? t("save") : t("create")}</button>
    </form>
  );
  return (
    <>
      {saved ? <p role="status" className="rounded-card border border-border p-3 font-semibold">{saved === "1" ? t("saved") : t("failed")}</p> : null}
      <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4 text-sm">{t("how")}</p>
      <section className="flex flex-col gap-3 rounded-card border border-border p-4">
        <h2 className="font-semibold">{t("new")}</h2>
        {form()}
      </section>
      {rows.length ? (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-card border border-border p-4">
              <p className="font-semibold">{r.code} · {r.percent_bp / 100}% · {t("used", { n: r.uses })}{r.active ? "" : ` · ${t("inactive")}`}</p>
              {form(r)}
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">{t("empty")}</p>}
    </>
  );
}
