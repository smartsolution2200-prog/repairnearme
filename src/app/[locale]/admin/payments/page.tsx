import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { deletePaymentKeys, registerPaymentWebhook, savePaymentKeys, savePaymentSettings } from "@/lib/payments/actions";
import { credentialSource, mobilePayEnv } from "@/lib/payments/mobilepay";
import { createServiceClient } from "@/lib/supabase/service";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/payments">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminPayments" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/payments">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminPayments">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

type SP = Promise<Record<string, string | string[] | undefined>>;
const INPUT = "min-h-11 rounded-lg border border-border bg-background px-3";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-background";

type Shop = { id: string; display_name: string; status: string };
type Setting = { partner_id: string; mobilepay_enabled: boolean; mobilepay_msn: string | null; credential_set: string };

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const t = await getTranslations({ locale, namespace: "AdminPayments" });
  const sp = await searchParams;
  const supabase = await createClient();
  const [shops, settings, recent, saved] = await Promise.all([
    supabase.from("partners").select("id, display_name, status").in("status", ["approved", "suspended"]).order("display_name"),
    supabase.from("partner_payment_settings").select("partner_id, mobilepay_enabled, mobilepay_msn, credential_set"),
    supabase.from("repair_job_payments").select("reference, amount_ore, state, environment, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.rpc("admin_payment_credentials_status"),
  ]);
  const savedSets = (saved.data ?? []) as { credential_set: string; client_id_hint: string | null; updated_at: string }[];
  const sets = new Set<string>(["main", ...((settings.data ?? []) as Setting[]).map((x) => x.credential_set), ...savedSets.map((x) => x.credential_set)]);
  const source = new Map(await Promise.all([...sets].map(async (x) => [x, await credentialSource(x)] as const)));
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  const keysNotice = typeof sp.keys === "string" && ["saved", "deleted", "invalid", "failed", "no_secret"].includes(sp.keys) ? sp.keys : null;
  const byShop = new Map(((settings.data ?? []) as Setting[]).map((s) => [s.partner_id, s]));
  const env = mobilePayEnv();
  const serverReady = !!createServiceClient();
  const kr = new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-GB", { style: "currency", currency: "DKK" });
  return (
    <>
      {sp.saved ? <p role="status" className="rounded-card border border-border p-3 font-semibold">{sp.saved === "1" ? t("saved") : t("failed")}</p> : null}
      {sp.webhook ? <p role="status" className="rounded-card border border-border p-3 font-semibold">{sp.webhook === "1" ? t("webhookOk") : t("webhookFailed")}</p> : null}
      {keysNotice ? <p role="status" className="rounded-card border border-border p-3 font-semibold">{t(`keys.${keysNotice as "saved"}`)}</p> : null}
      <div className="alert-info flex flex-col gap-1">
        <p className="font-semibold">{t(env === "production" ? "envProduction" : "envTest")}</p>
        <p>{serverReady ? t("serverReady") : t("serverMissing")}</p>
        <p>{t("how")}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {((shops.data ?? []) as Shop[]).map((s) => {
          const cur = byShop.get(s.id);
          const set = cur?.credential_set ?? "main";
          const keys = !!source.get(set);
          return (
            <li key={s.id} className="flex flex-col gap-2 rounded-card border border-border p-4">
              <p className="font-semibold">{s.display_name}{s.status !== "approved" ? ` · ${s.status}` : ""}</p>
              <p className="text-sm">
                {cur?.mobilepay_enabled ? t("on") : t("off")} · {keys ? t("keysFound", { set }) : t("keysMissing", { set })}
              </p>
              <form action={savePaymentSettings} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="partnerId" value={s.id} />
                <label className="flex flex-col gap-1 text-sm font-semibold">{t("msn")}
                  <input name="msn" inputMode="numeric" pattern="[0-9]{4,10}" defaultValue={cur?.mobilepay_msn ?? ""} className={`${INPUT} w-36`} /></label>
                <label className="flex flex-col gap-1 text-sm font-semibold">{t("credentialSet")}
                  <input name="credentialSet" pattern="[a-z0-9_]{1,32}" defaultValue={set} className={`${INPUT} w-32`} /></label>
                <label className="flex flex-col gap-1 text-sm font-semibold">{t("status")}
                  <select name="enabled" defaultValue={cur?.mobilepay_enabled ? "true" : "false"} className={INPUT}>
                    <option value="true">{t("on")}</option><option value="false">{t("off")}</option>
                  </select></label>
                <button type="submit" className={BTN}>{t("save")}</button>
              </form>
              {cur?.mobilepay_msn && keys ? (
                <form action={registerPaymentWebhook}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="partnerId" value={s.id} />
                  <button type="submit" className={OUTLINE}>{t("registerWebhook")}</button>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
      <section aria-labelledby="keys-heading" className="flex flex-col gap-3 rounded-card border border-border p-4">
        <h2 id="keys-heading" className="text-lg font-semibold">{t("keys.heading")}</h2>
        <p className="text-sm">{t("keys.help")}</p>
        <ul className="flex flex-col gap-1 text-sm">
          {[...sets].map((x) => {
            const row = savedSets.find((r) => r.credential_set === x);
            const src = source.get(x);
            return (
              <li key={x} className="flex flex-wrap items-center gap-3">
                <span className="font-semibold">{x}</span>
                <span>{src === "env" ? t("keys.fromServer") : src === "site" ? t("keys.fromSite", { hint: row?.client_id_hint ?? "", when: row ? when.format(new Date(row.updated_at)) : "" }) : row ? t("keys.unreadable") : t("keys.none")}</span>
                {row ? (
                  <form action={deletePaymentKeys}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="credentialSet" value={x} />
                    <button type="submit" className="link text-danger">{t("keys.delete")}</button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
        <form action={savePaymentKeys} className="flex flex-col gap-3" autoComplete="off">
          <input type="hidden" name="locale" value={locale} />
          <label className="flex flex-col gap-1 text-sm font-semibold">{t("credentialSet")}
            <input name="credentialSet" required pattern="[a-z0-9_]{1,32}" defaultValue="main" className={`${INPUT} w-40`} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold">client_id
            <input name="clientId" type="password" required autoComplete="off" spellCheck={false} className={INPUT} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold">client_secret
            <input name="clientSecret" type="password" required autoComplete="off" spellCheck={false} className={INPUT} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold">Ocp-Apim-Subscription-Key
            <input name="subscriptionKey" type="password" required autoComplete="off" spellCheck={false} className={INPUT} /></label>
          <div><button type="submit" className={BTN}>{t("keys.save")}</button></div>
        </form>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("recent")}</h2>
        {(recent.data ?? []).length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {(recent.data as { reference: string; amount_ore: number; state: string; environment: string; created_at: string }[]).map((p) => (
              <li key={p.reference}>{p.reference} · {kr.format(p.amount_ore / 100)} · {p.state}{p.environment === "test" ? " · test" : ""}</li>
            ))}
          </ul>
        ) : <p className="text-muted">{t("none")}</p>}
      </section>
    </>
  );
}
