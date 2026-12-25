import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { SITE } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

/** Who the customer's agreement is with: shown right above the button that books. */
export default async function AgreementWith({ partnerId, shop, locale }: { partnerId: string; shop: string; locale: Locale }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("partner_contract_party", { p_partner_id: partnerId });
  if (error) console.error("contract party load failed", error.code);
  const party = (data as { legal_name: string; cvr: string }[] | null)?.[0];
  const t = await getTranslations({ locale, namespace: "Contracts.agreement" });
  return (
    <div className="rounded-lg border-2 border-ink bg-card p-4">
      <p className="text-lg font-bold">{t("heading", { shop })}</p>
      {party ? <p className="text-sm font-semibold">{party.legal_name} · CVR {party.cvr}</p> : null}
      <p className="mt-1 text-sm">{t(party?.cvr === SITE.company.cvr ? "own" : "body", { shop, company: SITE.company.name })}</p>
      <p className="mt-1 text-sm">{t("technician")}</p>
    </div>
  );
}
