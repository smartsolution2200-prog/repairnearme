import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { COMMISSION_KINDS, type CommissionKind, formatCommission, parseKroner } from "@/lib/admin/commissions";
import { saveCommissionRule, setCommissionRuleActive } from "@/lib/admin/commissions-actions";
import { FormMessage } from "@/components/auth/FormParts";

const INPUT = "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground";
const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-card";
const NOTICES = ["added", "saved", "on", "off"] as const;
const ERRORS = ["value", "dates", "note", "scopeTaken", "generic"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PAGE = 1000;

type Rule = {
  id: string; partner_id: string | null; category_id: string | null; kind: CommissionKind;
  percent_bp: number | null; fixed_ore: number | null; starts_on: string | null; ends_on: string | null;
  note: string | null; active: boolean;
};
type Option = { id: string; name: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/commissions">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminCommissions" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminCommissionsPage({ params, searchParams }: PageProps<"/[locale]/admin/commissions">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminCommissions" });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminCommissions locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function loadAll<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) {
      console.error("admin commissions load failed", error.code);
      return null;
    }
    rows.push(...(data as T[]));
    if ((data as T[]).length < PAGE) return rows;
  }
}

type Preview = { rule_id: string; kind: CommissionKind; percent_bp: number | null; fixed_ore: number | null; commission_ore: number; partner_ore: number };

/** The commission that would apply now, "none" when no rule applies, "bad" for an unreadable amount. */
async function previewFor(partnerId: string, categoryId: string, amount: number | null): Promise<Preview | "none" | "bad"> {
  if (amount === null) return "bad";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("commission_preview", { p_partner_id: partnerId, p_category_id: categoryId || null, p_amount_ore: amount });
  if (error) {
    console.error("commission preview failed", error.code);
    return "bad";
  }
  return ((data as Preview[] | null) ?? [])[0] ?? "none";
}

async function AdminCommissions({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. The database functions check for admin again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminCommissions" });
  const sp = await searchParams;
  const supabase = await createClient();
  const [rules, partners, categories] = await Promise.all([
    loadAll<Rule>((a, b) => supabase.from("commission_rules")
      .select("id, partner_id, category_id, kind, percent_bp, fixed_ore, starts_on, ends_on, note, active")
      .order("active", { ascending: false }).order("created_at").order("id").range(a, b)),
    loadAll<{ id: string; display_name: string }>((a, b) => supabase.from("partners")
      .select("id, display_name").order("display_name").order("id").range(a, b)),
    supabase.from("service_categories").select("id, name_da, name_en").order("sort_order").order("name_en"),
  ]);
  const shops: Option[] = (partners ?? []).map((p) => ({ id: p.id, name: p.display_name }));
  const cats: Option[] = ((categories.data ?? []) as { id: string; name_da: string; name_en: string }[])
    .map((c) => ({ id: c.id, name: locale === "da" ? c.name_da : c.name_en }));
  const shopName = (id: string | null) => (id ? shops.find((s) => s.id === id)?.name ?? t("unknownShop") : t("allShops"));
  const catName = (id: string | null) => (id ? cats.find((c) => c.id === id)?.name ?? t("unknownCategory") : t("allRepairs"));
  const notice = NOTICES.find((n) => n === sp.done);
  const problem = ERRORS.find((e) => e === sp.error) ?? (sp.error || !rules || !partners || categories.error ? "generic" : null);
  const hasGlobal = (rules ?? []).some((r) => r.active && !r.partner_id && !r.category_id && !r.starts_on && !r.ends_on);
  const valueText = (r: Rule) => {
    const v = r.kind === "percent" ? (r.percent_bp ?? 0) / 100 : (r.fixed_ore ?? 0) / 100;
    return locale === "da" ? String(v).replace(".", ",") : String(v);
  };

  // Preview: ?pp=<shop>&pc=<category>&pa=<amount in kr.>
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  const pp = UUID.test(one(sp.pp)) ? one(sp.pp) : "";
  const pc = UUID.test(one(sp.pc)) ? one(sp.pc) : "";
  const pa = one(sp.pa).slice(0, 20);
  const amount = pa ? parseKroner(pa) : null;
  const preview = pp && pa ? await previewFor(pp, pc, amount) : null;
  const kr = (ore: number) => formatCommission("fixed", null, ore, locale);

  const ruleForm = (r?: Rule) => {
    const p = r ? `rule-${r.id}` : "rule-new";
    const sel = (name: string, label: string, value: string, opts: { value: string; label: string }[]) => (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${p}-${name}`} className="text-sm font-semibold">{label}</label>
        <select id={`${p}-${name}`} name={name} defaultValue={value} className={INPUT}>
          {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    );
    const inp = (name: string, label: string, value: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${p}-${name}`} className="text-sm font-semibold">{label}</label>
        <input id={`${p}-${name}`} name={name} defaultValue={value} className={INPUT}
          aria-describedby={hint ? `${p}-${name}-hint` : undefined} {...props} />
        {hint ? <p id={`${p}-${name}-hint`} className="text-sm text-muted">{hint}</p> : null}
      </div>
    );
    return (
      <form action={saveCommissionRule} className="flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        {r ? <input type="hidden" name="id" value={r.id} /> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {sel("partnerId", t("shop"), r?.partner_id ?? "", [{ value: "", label: t("allShops") }, ...shops.map((s) => ({ value: s.id, label: s.name }))])}
          {sel("categoryId", t("category"), r?.category_id ?? "", [{ value: "", label: t("allRepairs") }, ...cats.map((c) => ({ value: c.id, label: c.name }))])}
          {sel("kind", t("kind"), r?.kind ?? "percent", COMMISSION_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })))}
          {inp("value", t("value"), r ? valueText(r) : "", { required: true, inputMode: "decimal", maxLength: 12, autoComplete: "off" }, t("valueHint"))}
          {inp("startsOn", t("startsOn"), r?.starts_on ?? "", { type: "date" })}
          {inp("endsOn", t("endsOn"), r?.ends_on ?? "", { type: "date" }, t("datesHint"))}
        </div>
        {inp("note", t("note"), r?.note ?? "", { maxLength: 300 })}
        <div><button type="submit" className={BUTTON}>{t(r ? "save" : "add")}</button></div>
      </form>
    );
  };

  return (
    <>
      <p><Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link></p>
      <h1 className="page-title">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4 text-sm">{t("noPayments")}</p>
      <p><Link href="/admin/commissions/statements" className="font-semibold text-primary underline">{t("statementsLink")}</Link></p>
      {notice ? <FormMessage tone="success">{t(`notices.${notice}`)}</FormMessage> : null}
      {problem ? <FormMessage tone="error">{t(`errors.${problem}`)}</FormMessage> : null}
      {rules && !hasGlobal ? <FormMessage tone="error">{t("noGlobal")}</FormMessage> : null}

      <section aria-labelledby="rules-heading" className="flex flex-col gap-3">
        <h2 id="rules-heading" className="text-xl font-semibold">{t("rulesHeading")}</h2>
        {rules?.length ? (
          <ul className="flex flex-col gap-2">
            {rules.map((r) => {
              const scope = t("scope", { shop: shopName(r.partner_id), category: catName(r.category_id) });
              return (
                <li key={r.id} className="flex min-w-0 flex-col gap-2 rounded-card border border-border p-4">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{formatCommission(r.kind, r.percent_bp, r.fixed_ore, locale)}</span>
                    <span className="break-words">{scope}</span>
                    {r.active ? null : <span className="rounded-full border border-border px-2 text-sm">{t("offBadge")}</span>}
                    {r.starts_on || r.ends_on ? <span className="rounded-full border border-border px-2 text-sm">{t("datedBadge")}</span> : null}
                  </p>
                  {r.starts_on || r.ends_on ? (
                    <p className="text-sm text-muted">{t("period", { from: r.starts_on ?? "…", to: r.ends_on ?? "…" })}</p>
                  ) : null}
                  {r.note ? <p className="break-words text-sm text-muted">{r.note}</p> : null}
                  <details>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary">{t("edit", { scope })}</summary>
                    <div className="pt-2">{ruleForm(r)}</div>
                  </details>
                  <form action={setCommissionRuleActive}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="active" value={r.active ? "0" : "1"} />
                    <button type="submit" className={OUTLINE} aria-label={t(r.active ? "switchOffFor" : "switchOnFor", { scope })}>
                      {t(r.active ? "switchOff" : "switchOn")}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        ) : rules ? <p className="rounded-card border border-border p-4 text-muted">{t("empty")}</p> : null}
        <p className="text-sm text-muted">{t("order")}</p>
      </section>

      <section aria-labelledby="rule-add" className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5">
        <h2 id="rule-add" className="text-lg font-semibold">{t("addHeading")}</h2>
        {ruleForm()}
      </section>

      <section aria-labelledby="preview-heading" className="flex flex-col gap-3 rounded-card border border-border p-5">
        <h2 id="preview-heading" className="text-lg font-semibold">{t("previewHeading")}</h2>
        <form method="get" className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pv-shop" className="text-sm font-semibold">{t("shop")}</label>
            <select id="pv-shop" name="pp" defaultValue={pp} required className={INPUT}>
              <option value="">{t("chooseShop")}</option>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pv-cat" className="text-sm font-semibold">{t("category")}</label>
            <select id="pv-cat" name="pc" defaultValue={pc} className={INPUT}>
              <option value="">{t("anyRepair")}</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pv-amount" className="text-sm font-semibold">{t("amount")}</label>
            <input id="pv-amount" name="pa" defaultValue={pa} required inputMode="decimal" maxLength={12} className={INPUT} />
          </div>
          <div><button type="submit" className={OUTLINE}>{t("calculate")}</button></div>
        </form>
        <div aria-live="polite">
          {preview === "bad" ? <FormMessage tone="error">{t("previewBad")}</FormMessage> : null}
          {preview === "none" ? <p>{t("previewNone")}</p> : null}
          {preview && typeof preview === "object" && amount !== null ? (
            <p>{t("previewResult", {
              rule: formatCommission(preview.kind, preview.percent_bp, preview.fixed_ore, locale),
              amount: kr(amount), commission: kr(preview.commission_ore), partner: kr(preview.partner_ore),
            })}</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
