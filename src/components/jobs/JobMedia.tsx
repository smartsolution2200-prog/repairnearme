import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { addJobMedia, setJobPaid } from "@/lib/jobs/media-actions";
import { isKioskAction } from "@/lib/kiosk/codes";
import { HANDOVER_STAGE, JOB_MEDIA_STAGES } from "@/lib/jobs/media";

const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";
const INPUT = "min-h-11 w-full rounded-lg border border-muted bg-background px-3 text-base text-foreground";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-background";

type Media = { id: number; stage: string; kind: "photo" | "video"; path: string; note: string | null; uploader_kind: string; created_at: string };

/** Photos/videos per stage and the "paid at the shop" mark. Row and storage rules decide who sees and adds. */
export default async function JobMedia({ jobId, locale, canAdd, notice, online = false }: { jobId: string; locale: Locale; canAdd: boolean; notice?: string; online?: boolean }) {
  const t = await getTranslations({ locale, namespace: "JobMedia" });
  const supabase = await createClient();
  const [media, job] = await Promise.all([
    supabase.from("repair_job_media").select("id, stage, kind, path, note, uploader_kind, created_at").eq("job_id", jobId).order("id"),
    supabase.from("repair_jobs").select("paid_at").eq("id", jobId).maybeSingle(),
  ]);
  const rows = (media.data ?? []) as Media[];
  const signed = rows.length
    ? (await supabase.storage.from("job-media").createSignedUrls(rows.map((r) => r.path), 3600)).data ?? []
    : [];
  const url = new Map(signed.map((s) => [s.path, s.signedUrl ?? undefined]));
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  const paidAt = (job.data?.paid_at as string | null | undefined) ?? null;
  const known = ["added", "type", "size", "failed"].find((n) => n === notice);

  return (
    <>
      <section aria-labelledby="payment-heading" className={CARD}>
        <h2 id="payment-heading" className="text-lg font-semibold">{t("paymentHeading")}</h2>
        <p className="font-semibold">{paidAt ? t("paid", { when: when.format(new Date(paidAt)) }) : t("notPaid")}</p>
        <p className="text-sm text-muted">{t(online ? "paymentNoteOnline" : "paymentNote")}</p>
        {canAdd ? (
          <form action={setJobPaid}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="jobId" value={jobId} />
            <input type="hidden" name="paid" value={paidAt ? "0" : "1"} />
            <button type="submit" className={OUTLINE}>{t(paidAt ? "markUnpaid" : "markPaid")}</button>
          </form>
        ) : null}
      </section>

      <section aria-labelledby="media-heading" className={CARD}>
        <h2 id="media-heading" className="text-lg font-semibold">{t("heading")}</h2>
        <p className="text-sm text-muted">{t("intro")}</p>
        {known ? <p role="status" className="rounded-lg border border-border p-3 text-sm">{t(`notices.${known}`)}</p> : null}
        {([...JOB_MEDIA_STAGES, HANDOVER_STAGE] as const).map((stage) => {
          const list = rows.filter((r) => r.stage === stage);
          if (!list.length) return null;
          return (
            <div key={stage} className="flex flex-col gap-2">
              <h3 className="font-semibold">{t(`stages.${stage}`)}</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {list.map((m) => (
                  <li key={m.id} className="flex flex-col gap-1 text-sm">
                    {m.kind === "video" ? (
                      <video src={url.get(m.path)} controls preload="metadata" className="aspect-square w-full rounded-lg bg-background object-cover" />
                    ) : (
                      <a href={url.get(m.path)} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url.get(m.path)} alt={t("alt", { stage: t(`stages.${stage}`) })} className="aspect-square w-full rounded-lg bg-background object-cover" />
                      </a>
                    )}
                    <span className="text-muted">{when.format(new Date(m.created_at))} · {t(`by.${m.uploader_kind}`)}</span>
                    {m.note ? <span className="break-words">{stage === HANDOVER_STAGE && isKioskAction(m.note) ? t(`handover.${m.note}`) : m.note}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {!rows.length ? <p className="text-muted">{t("empty")}</p> : null}
        {canAdd ? (
          <form action={addJobMedia} className="flex flex-col gap-3 border-t border-border pt-4">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="jobId" value={jobId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="media-stage" className="text-sm font-semibold">{t("stage")}</label>
                <select id="media-stage" name="stage" className={INPUT}>
                  {JOB_MEDIA_STAGES.map((s) => <option key={s} value={s}>{t(`stages.${s}`)}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="media-file" className="text-sm font-semibold">{t("file")}</label>
                <input id="media-file" name="file" type="file" required accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" capture="environment" className="min-h-11 text-base" aria-describedby="media-hint" />
              </div>
            </div>
            <p id="media-hint" className="text-sm text-muted">{t("hint")}</p>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="media-note" className="text-sm font-semibold">{t("note")}</label>
              <input id="media-note" name="note" maxLength={300} className={INPUT} />
            </div>
            <div><button type="submit" className={BTN}>{t("upload")}</button></div>
          </form>
        ) : null}
      </section>
    </>
  );
}
