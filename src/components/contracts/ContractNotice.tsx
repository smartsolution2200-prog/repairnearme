import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { loadMyContracts } from "@/lib/contracts/load";
import { contractStep } from "@/lib/contracts/text";

/** Reminds a shop owner or technician of a contract to sign, and tells a new one that it is needed before the start. */
export default async function ContractNotice({ locale }: { locale: Locale }) {
  const open = ((await loadMyContracts()) ?? []).filter((s) => contractStep(s) === "sign" || !s.ok);
  if (!open.length) return null;
  const t = await getTranslations({ locale, namespace: "Contracts.notice" });
  return (
    <section aria-labelledby="contract-notice" className="rounded-card border-2 border-primary bg-card p-5">
      <h2 id="contract-notice" className="text-lg font-semibold">{t(open.some((s) => contractStep(s) === "sign") ? "ready" : "waiting")}</h2>
      <p className="mt-1">{t(open.some((s) => !s.ok) ? "blocked" : "reminder")}</p>
      <p className="mt-3"><Link href="/account/contracts" className="btn-primary">{t("link")}</Link></p>
    </section>
  );
}
