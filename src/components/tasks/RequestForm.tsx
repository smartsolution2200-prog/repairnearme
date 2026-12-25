"use client";

import { type DragEvent, type FormEvent, startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage } from "@/components/auth/FormParts";
import CameraDialog from "@/components/tasks/CameraDialog";
import Icon from "@/components/site/Icon";
import { shrinkImage } from "@/lib/shrink-image";
import { type PostTaskState, postTask } from "@/lib/tasks/actions";
import {
  type BudgetType, type DetailField, type FormKind, type MediaProblem, type TaskField,
  BUDGET_TYPES, DEFAULT_SERVICE_TYPE, DETAIL_FIELDS, SERVICE_TYPES, TASK_MEDIA_TYPES, TASK_PHOTOS, TASK_VIDEOS, URGENCIES,
  asksTitle, mediaProblem,
} from "@/lib/tasks/tasks";

type Item = { slug: string; name: string };
export type RequestMain = Item & { formKind: FormKind; subs: Item[] };

const LABEL = "text-sm font-semibold";
/** Longest side of a picture after shrinking; clear enough to judge a repair. */
const MAX_SIDE = 2000;

/** The repair request form. The questions follow the chosen category. */
export default function RequestForm({ mains, brands, main: givenMain, category: givenCategory, today }: {
  mains: RequestMain[]; brands: Item[]; main: string; category: string; today: string;
}) {
  const t = useTranslations("Tasks");
  const locale = useLocale();
  const [state, action, pending] = useActionState(postTask, {} as PostTaskState);
  const [mainSlug, setMain] = useState(givenMain);
  const [budgetType, setBudgetType] = useState<BudgetType>("open");
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [dragging, setDragging] = useState(false);
  const [camera, setCamera] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<MediaProblem | null>(null);
  const [preparing, setPreparing] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const main = mains.find((m) => m.slug === mainSlug);
  const kind = main?.formKind;
  const errors = state.errors ?? {};

  useEffect(() => {
    if (state.errors) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    else if (state.error) form.current?.querySelector<HTMLElement>('[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [state]);

  // Sent by hand, so React does not empty the fields when an answer needs fixing.
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    data.delete("photos");
    for (const f of files) data.append("photos", f.file);
    startTransition(() => action(data));
  }

  /** Keeps the files that fit; the message says why the others were left out. */
  async function add(chosen: File[]) {
    if (!chosen.length || preparing) return;
    setPreparing(true);
    const next = [...files];
    let problem: MediaProblem | null = null;
    // One at a time: many large phone pictures at once can use up the phone's memory.
    for (const f of chosen) {
      const file = await shrinkImage(f, MAX_SIDE);
      const p = mediaProblem([...next.map((n) => n.file), file]);
      if (p) problem = p;
      else next.push({ file, url: URL.createObjectURL(file) });
    }
    setPreparing(false);
    setFileError(problem);
    setFiles(next);
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void add([...e.dataTransfer.files]);
  }

  /** Phones and tablets open their own camera app; computers use the camera window. */
  function openCamera() {
    if (window.matchMedia("(pointer: coarse)").matches) cameraInput.current?.click();
    else setCamera(true);
  }

  function remove(i: number) {
    URL.revokeObjectURL(files[i].url);
    setFiles(files.filter((_, n) => n !== i));
    setFileError(null);
  }

  const photoCount = files.filter((f) => !f.file.type.startsWith("video/")).length;
  const countText = preparing ? t("form.preparing") : files.length ? t("form.photoCount", { n: photoCount, max: TASK_PHOTOS }) : "";

  const err = (field: TaskField) => (errors[field] ? `rq-${field}-error` : undefined);
  const bad = (field: TaskField, hint?: string) => ({
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": [hint, err(field)].filter(Boolean).join(" ") || undefined,
  });
  const message = (field: TaskField) => {
    if (!errors[field]) return null;
    const key = field.startsWith("details.") ? (errors[field] === "required" ? "detailRequired" : "detailInvalid") : field;
    return <p id={err(field)} className="text-sm text-danger">{t(`errors.field.${key}`)}</p>;
  };
  const optional = (label: string) => `${label} (${t("form.optional")})`;

  const detail = (f: DetailField) => {
    const field: TaskField = `details.${f.key}`;
    const id = `rq-${f.key}`;
    const label = t(`details.${f.key}`);
    return (
      <div key={f.key} className="flex flex-col gap-1.5">
        <label htmlFor={id} className={LABEL}>{f.required ? label : optional(label)}</label>
        {f.options ? (
          <select id={id} name={`d-${f.key}`} required={f.required} defaultValue="" className="field" {...bad(field)}>
            <option value="" disabled={f.required}>{t("form.chooseOption")}</option>
            {f.options.map((o) => <option key={o} value={o}>{t(`options.${f.key}.${o}`)}</option>)}
          </select>
        ) : (
          <input id={id} name={`d-${f.key}`} required={f.required} maxLength={f.key === "year" ? 4 : 100} inputMode={f.numeric ? "numeric" : undefined}
            placeholder={t.has(`detailHints.${f.key}`) ? t(`detailHints.${f.key}`) : undefined} className="field" {...bad(field)} />
        )}
        {message(field)}
      </div>
    );
  };

  return (
    <form ref={form} action={action} onSubmit={submit} className="flex flex-col gap-6">
      <input type="hidden" name="locale" value={locale} />
      {state.errors ? <FormMessage tone="error">{t("errors.fixFields")}</FormMessage> : null}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`, { photos: TASK_PHOTOS })}</FormMessage> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rq-main" className={LABEL}>{t("form.main")}</label>
          <select id="rq-main" required value={mainSlug} onChange={(e) => setMain(e.target.value)} className="field">
            <option value="" disabled>{t("form.chooseMain")}</option>
            {mains.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rq-category" className={LABEL}>{t("form.category")}</label>
          <select key={mainSlug} id="rq-category" name="category" required disabled={!main} className="field"
            defaultValue={main?.subs.some((s) => s.slug === givenCategory) ? givenCategory : ""} {...bad("category")}>
            <option value="" disabled>{main ? t("form.choose") : t("form.chooseMainFirst")}</option>
            {main?.subs.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
          {message("category")}
        </div>
      </div>

      {main && kind ? (
        <>
          <fieldset key={`kind-${kind}`} className="flex flex-col gap-4 border-t border-border pt-4">
            <legend className="float-left mb-3 w-full text-lg font-semibold">{t(`form.about.${kind}`)}</legend>
            <div className="clear-both grid gap-4 sm:grid-cols-2">
              {kind === "device" ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="rq-brand" className={LABEL}>{optional(t("form.brand"))}</label>
                  <select id="rq-brand" name="brand" className="field" defaultValue="" {...bad("brand")}>
                    <option value="">{t("form.brandAny")}</option>
                    {brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
                  </select>
                  {message("brand")}
                </div>
              ) : null}
              {asksTitle(kind) ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="rq-title" className={LABEL}>{t(`form.titleLabel.${kind as "device"}`)}</label>
                  <input id="rq-title" name="title" required minLength={2} maxLength={100} placeholder={t(`form.titleHint.${kind as "device"}`)} className="field" {...bad("title")} />
                  {message("title")}
                </div>
              ) : null}
              {DETAIL_FIELDS[kind].map(detail)}
            </div>
            <div className="flex flex-col gap-2">
              <p className={LABEL}>{optional(t("form.photos"))}</p>
              <input ref={cameraInput} type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" className="hidden"
                onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.value = ""; void add(chosen); }} />
              <div onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}
                className={`flex flex-col items-center gap-4 rounded-card border-2 border-dashed px-4 py-6 text-center transition-colors ${dragging ? "border-primary bg-secondary-soft" : "border-border bg-card"}`}>
                <div className="flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
                  <button type="button" onClick={openCamera} disabled={preparing} className="btn-primary min-h-12 text-base disabled:opacity-70">
                    <Icon name="camera" className="h-5 w-5" />
                    {t("form.takePhoto")}
                  </button>
                  <input id="rq-photos" name="photos" type="file" multiple accept={Object.keys(TASK_MEDIA_TYPES).join(",")} disabled={preparing}
                    onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.value = ""; void add(chosen); }}
                    aria-describedby="rq-photos-hint" aria-invalid={fileError ? true : undefined} className="peer sr-only" />
                  <label htmlFor="rq-photos" className="btn-outline min-h-12 text-base peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring">
                    <Icon name="grid" className="h-5 w-5" />
                    {t("form.addPhotos")}
                  </label>
                </div>
                <span className="text-sm text-muted">{t("form.addPhotosHelp")}</span>
              </div>
              <p role="status" className="text-sm font-semibold">{countText}</p>
              {camera ? (
                <CameraDialog onPicture={(f) => void add([f])} onClose={() => setCamera(false)} full={photoCount >= TASK_PHOTOS} busy={preparing}
                  status={fileError ? t(`errors.${fileError}`, { photos: TASK_PHOTOS }) : countText} />
              ) : null}
              {fileError ? <p role="alert" className="text-sm text-danger">{t(`errors.${fileError}`, { photos: TASK_PHOTOS })}</p> : null}
              {files.length ? (
                <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                  {files.map(({ file, url }, i) => {
                    const video = file.type.startsWith("video/");
                    const label = t(video ? "form.videoItem" : "form.photoItem", { n: i + 1, mb: (file.size / 1048576).toFixed(1) });
                    return (
                      <li key={url} className="relative aspect-square overflow-hidden rounded-xl border border-border bg-card">
                        {video ? (
                          <video src={url} aria-label={label} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url} alt={label} className="h-full w-full object-cover" />
                        )}
                        <button type="button" disabled={preparing} aria-label={t("form.removeFile", { n: i + 1 })} onClick={() => remove(i)}
                          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center">
                          <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-lg leading-none text-white">×</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <p id="rq-photos-hint" className="text-sm text-muted">{t("form.photosHint", { photos: TASK_PHOTOS, videos: TASK_VIDEOS })}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="rq-description" className={LABEL}>{t("form.description")}</label>
              <textarea id="rq-description" name="description" required minLength={20} maxLength={2000} rows={5} className="field py-2" {...bad("description", "rq-description-hint")} />
              <p id="rq-description-hint" className="text-sm text-muted">{t("form.descriptionHint")}</p>
              {message("description")}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-3 border-t border-border pt-4">
            <legend className="float-left mb-3 w-full text-lg font-semibold">{t("form.budgetHeading")}</legend>
            <div className="clear-both flex flex-wrap gap-x-6">
              {BUDGET_TYPES.map((b) => (
                <label key={b} className="flex min-h-11 items-center gap-2">
                  <input type="radio" name="budgetType" value={b} checked={budgetType === b} onChange={() => setBudgetType(b)} className="h-5 w-5 accent-[var(--primary)]" />
                  {t(`form.budgetTypes.${b}`)}
                </label>
              ))}
            </div>
            {budgetType !== "open" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="rq-budget" className={LABEL}>{t(budgetType === "range" ? "form.budgetFrom" : "form.budget")}</label>
                  <input id="rq-budget" name="budget" inputMode="decimal" maxLength={12} required className="field" {...bad("budget")} />
                  {message("budget")}
                </div>
                {budgetType === "range" ? (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="rq-budget-max" className={LABEL}>{t("form.budgetTo")}</label>
                    <input id="rq-budget-max" name="budgetMax" inputMode="decimal" maxLength={12} required className="field" {...bad("budgetMax")} />
                    {message("budgetMax")}
                  </div>
                ) : null}
              </div>
            ) : null}
            <p className="text-sm text-muted">{t("form.budgetHint")}</p>
          </fieldset>

          <fieldset className="flex flex-col gap-4 border-t border-border pt-4">
            <legend className="float-left mb-3 w-full text-lg font-semibold">{t("form.whereHeading")}</legend>
            <div className="clear-both flex flex-wrap gap-x-6" key={`where-${kind}`} role="group" aria-label={t("form.serviceTypes")}>
              {SERVICE_TYPES.map((s) => (
                <label key={s} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" name="serviceTypes" value={s} defaultChecked={s === DEFAULT_SERVICE_TYPE[kind]} className="h-5 w-5 accent-[var(--primary)]" {...bad("serviceTypes")} />
                  {t(`serviceTypes.${s}`)}
                </label>
              ))}
            </div>
            {message("serviceTypes")}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rq-postcode" className={LABEL}>{t("form.postcode")}</label>
                <input id="rq-postcode" name="postcode" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="postal-code" className="field" {...bad("postcode", "rq-place-hint")} />
                {message("postcode")}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rq-city" className={LABEL}>{t("form.city")}</label>
                <input id="rq-city" name="city" required maxLength={100} autoComplete="address-level2" className="field" {...bad("city", "rq-place-hint")} />
                {message("city")}
              </div>
              <p id="rq-place-hint" className="text-sm text-muted sm:col-span-2">{t("form.postcodeHint")}</p>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rq-urgency" className={LABEL}>{t("form.urgency")}</label>
                <select id="rq-urgency" name="urgency" defaultValue="flexible" className="field">
                  {URGENCIES.map((u) => <option key={u} value={u}>{t(`urgency.${u}`)}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rq-date" className={LABEL}>{optional(t("form.preferredDate"))}</label>
                <input id="rq-date" name="preferredDate" type="date" min={today} className="field" {...bad("preferredDate")} />
                {message("preferredDate")}
              </div>
            </div>
          </fieldset>

          <p className="alert-info">{t("form.reviewNote")}</p>
          <div>
            <button type="submit" disabled={pending || preparing} className="btn-primary disabled:opacity-70">
              {pending ? t("form.sending") : t("form.submit")}
            </button>
          </div>
        </>
      ) : <p className="text-muted">{t("form.pickFirst")}</p>}
    </form>
  );
}
