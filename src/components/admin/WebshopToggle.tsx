import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { setPartsShopVisible } from "@/lib/parts/actions";
import { PendingButton } from "@/components/site/PendingButton";
import Icon from "@/components/site/Icon";

/**
 * Admin status card for the parts webshop: "Webshop: Hidden / Visible" and
 * one big button to switch it. The database checks that the caller is admin.
 */
export default async function WebshopToggle({ locale, back }: { locale: "da" | "en"; back: "dashboard" | "parts" }) {
  const t = await getTranslations({ locale, namespace: "AdminParts.webshop" });
  const supabase = await createClient();
  const [{ data: s }, { data: pub }] = await Promise.all([
    supabase.from("parts_shop_settings").select("enabled").maybeSingle(),
    supabase.rpc("parts_shop_public"),
  ]);
  const visible = !!(s as { enabled: boolean } | null)?.enabled;
  // parts_shop_public.ready is true for admins once set up, even when hidden.
  const ready = !!(pub as { ready: boolean }[] | null)?.[0]?.ready;
  return (
    <section
      aria-labelledby={`webshop-${back}`}
      className={`flex flex-col gap-4 rounded-card border-2 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 ${visible ? "border-success/40 bg-success-soft" : "border-border bg-background"}`}
    >
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white ${visible ? "bg-success" : "bg-muted"}`}>
          <Icon name="cart" className="h-6 w-6" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 id={`webshop-${back}`} className="text-xl font-bold text-ink">
            {t("title")}{" "}
            <span className={visible ? "text-success" : "text-muted"}>{visible ? t("visible") : t("hidden")}</span>
          </h2>
          <p className="text-sm text-foreground">{visible ? t("visibleHelp") : t("hiddenHelp")}</p>
          {!ready ? <p className="text-sm font-semibold text-warning">{t("notReady")}</p> : null}
          <p className="text-sm">
            <Link href="/parts" className="link">{t("open")}</Link>
          </p>
        </div>
      </div>
      <form action={setPartsShopVisible} className="shrink-0">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="visible" value={visible ? "false" : "true"} />
        <PendingButton className={`${visible ? "btn-outline" : "btn-primary"} min-h-12 w-full px-6 text-base sm:w-auto`} pendingLabel={t("working")}>
          {visible ? t("hide") : t("show")}
        </PendingButton>
      </form>
    </section>
  );
}
