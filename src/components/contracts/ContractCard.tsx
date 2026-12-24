import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { type ContractState, contractBlocks, contractStep } from "@/lib/contracts/text";
import { dateTimeFormat } from "@/lib/jobs/load";
import SignForm from "./SignForm";

function ContractText({ body }: { body: string }) {
  return (
    <div className="flex flex-col gap-3 leading-7">
      {contractBlocks(body).map((b, i) => {
        if (b.type === "title") return <p key={i} className="text-lg font-bold">{b.text}</p>;
        if (b.type === "heading") return <h3 key={i} className="mt-2 font-semibold">{b.text}</h3>;
        if (b.type === "text") return <p key={i}>{b.text}</p>;
        return <ul key={i} className="flex list-disc flex-col gap-1 pl-5">{b.items.map((x, n) => <li key={n}>{x}</li>)}</ul>;
      })}
    </div>
  );
}

/** One party's contract: read and sign, what it is waiting for, and the signed copies. */
export default async function ContractCard({ state, locale }: { state: ContractState; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Contracts" });
  const step = contractStep(state);
  const date = dateTimeFormat(locale);
  const heading = `contract-${state.subject_id}`;
  return (
    <section aria-labelledby={heading} className="surface flex flex-col gap-4">
      <div>
        <h2 id={heading} className="text-lg font-semibold">{t(`kinds.${state.kind}`)}</h2>
        <p className="text-muted">{state.name}{state.cvr ? ` · CVR ${state.cvr}` : ""}</p>
      </div>
      {step === "signed" ? null : step === "sign" && state.current ? (
        <>
          <p>{t(state.signatures.length ? "newVersion" : "readFirst", { version: state.current.version })}</p>
          <div tabIndex={0} role="region" aria-label={t("textLabel")} className="max-h-[28rem] overflow-y-auto rounded-lg border border-border bg-card p-4">
            <ContractText body={locale === "da" ? state.current.body_da : state.current.body_en} />
          </div>
          <SignForm locale={locale} kind={state.kind} subject={state.subject_id} version={state.current.id} texts={{
            name: t("name"), nameHint: t("nameHint"), accept: t("accept", { name: state.name }), sign: t("sign"), signing: t("signing"),
            errors: { name: t("errors.name"), accept: t("errors.accept"), changed: t("errors.changed"), generic: t("errors.generic") },
          }} />
        </>
      ) : <p>{t(`wait.${step as "check" | "notOpen" | "paused"}`)}</p>}
      {state.signatures.length ? (
        <ul className="flex flex-col gap-2">
          {state.signatures.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>✓ {t("signed", { name: s.signer_name, date: date.format(new Date(s.signed_at)), version: s.version })}</span>
              <a href={`/api/contracts/pdf?id=${s.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary underline">{t("download")}</a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
