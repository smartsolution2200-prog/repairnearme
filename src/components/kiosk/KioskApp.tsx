"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Icon from "@/components/site/Icon";
import { type KioskLookup, findKioskCode, openKiosk, takeKioskStep } from "@/lib/kiosk/app-actions";
import QrScanner from "./QrScanner";

const INPUT = "min-h-14 w-full min-w-0 rounded-xl border border-muted bg-background px-4 text-xl text-foreground";
const BIG = "btn-primary min-h-16 w-full text-xl";

/** A smaller JPEG of the camera's picture: quick to send, and without the place it was taken. */
async function smallPhoto(file: File): Promise<Blob | null> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
}

/** First start on a device: scan, open or paste the kiosk's own app link from the admin. */
export function KioskSetup() {
  const t = useTranslations("Kiosk");
  const router = useRouter();
  const [scan, setScan] = useState(false);
  const [problem, setProblem] = useState<"badKey" | "error" | null>(null);
  const [busy, start] = useTransition();
  const open = (raw: string) => {
    setScan(false);
    setProblem(null);
    start(async () => {
      const r = await openKiosk(raw).catch(() => "error" as const);
      if (r === "ok") router.refresh();
      else setProblem(r);
    });
  };
  // Opened with the link itself: use it and take the secret out of the address bar.
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || !window.location.hash.startsWith("#k=")) return;
    tried.current = true;
    const raw = window.location.hash;
    window.history.replaceState(null, "", window.location.pathname);
    setTimeout(() => open(raw), 0);
  });

  return (
    <section className="flex flex-col gap-5">
      <h1 className="page-title">{t("setupTitle")}</h1>
      <p className="text-lg">{t("setupIntro")}</p>
      {problem ? <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-4 text-danger">{t(problem)}</p> : null}
      {busy ? <p role="status">{t("working")}</p> : scan ? <QrScanner onCode={open} onClose={() => setScan(false)} /> : (
        <button type="button" className={BIG} onClick={() => setScan(true)}><Icon name="camera" className="h-7 w-7" />{t("setupScan")}</button>
      )}
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); open(String(new FormData(e.currentTarget).get("link") ?? "")); }}>
        <label htmlFor="kiosk-link" className="font-semibold">{t("setupPaste")}</label>
        <input id="kiosk-link" name="link" required autoComplete="off" autoCapitalize="none" spellCheck={false} className={INPUT} />
        <button type="submit" disabled={busy} className="btn-outline min-h-12">{t("setupOpen")}</button>
      </form>
    </section>
  );
}

/** Scan or type a code; the app then shows the one thing to do. */
export default function KioskApp() {
  const t = useTranslations("Kiosk");
  const router = useRouter();
  const [scan, setScan] = useState(false);
  const [result, setResult] = useState<KioskLookup | null>(null);
  const [done, setDone] = useState<{ action: string; reference: string } | null>(null);
  const [problem, setProblem] = useState<"changed" | "error" | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [photoProblem, setPhotoProblem] = useState(false);
  const [busy, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  const dropPhoto = () => {
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
    setPhotoProblem(false);
  };
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    dropPhoto();
    const blob = await smallPhoto(file);
    if (blob) setPhoto({ blob, url: URL.createObjectURL(blob) });
    else setPhotoProblem(true);
  };
  const reset = () => {
    dropPhoto();
    setScan(false);
    setResult(null);
    setDone(null);
    setProblem(null);
  };
  useEffect(() => {
    if (result || done || problem) box.current?.focus();
  }, [result, done, problem]);

  const find = (raw: string) => {
    reset();
    start(async () => {
      const r = await findKioskCode(raw).catch(() => ({ state: "error" }) as const);
      if (r.state === "signedOut") router.refresh();
      else if (r.state === "error") setProblem("error");
      else setResult(r);
    });
  };
  const take = (r: Extract<KioskLookup, { state: "ok" }>, blob: Blob) => start(async () => {
    const form = new FormData();
    form.set("code", r.code);
    form.set("action", r.action);
    form.set("photo", new File([blob], "photo.jpg", { type: "image/jpeg" }));
    const x = await takeKioskStep(form).catch(() => "error" as const);
    if (x === "signedOut") return router.refresh();
    dropPhoto();
    if (x === "photo") return setPhotoProblem(true);
    setResult(null);
    if (x === "ok") {
      setDone({ action: r.action, reference: r.found.reference });
      router.refresh();
    } else setProblem(x);
  });

  if (busy) {
    return (
      <p role="status" className="surface flex min-h-40 items-center justify-center gap-3 text-xl font-semibold">
        <span aria-hidden="true" className="h-7 w-7 animate-spin rounded-full border-4 border-primary border-t-transparent" />{t("working")}
      </p>
    );
  }
  if (scan) return <QrScanner onCode={find} onClose={reset} />;

  const found = result && result.state !== "signedOut" && result.state !== "error" ? result.found : undefined;
  if (result || done || problem) {
    return (
      <div ref={box} tabIndex={-1} className="surface flex flex-col gap-5 outline-none">
        {found ? (
          <div>
            <p className="text-3xl font-bold">{found.reference}</p>
            <p className="text-xl">{found.device}</p>
            <p className="text-lg text-muted">{t("customer", { name: found.customer })}</p>
          </div>
        ) : null}
        {result?.state === "ok" ? (
          <>
            <p className="rounded-xl bg-card p-4 text-xl font-semibold">{t(`ask.${result.action}`, { ref: result.found.reference, shop: result.found.shop })}</p>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo.url} alt={t("photo.alt")} className="max-h-72 w-full rounded-xl bg-card object-contain" />
            ) : <p>{t("photo.help")}</p>}
            {photoProblem ? <p role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 font-semibold text-danger">{t("photo.failed")}</p> : null}
            <label className={`${photo ? "btn-outline min-h-12" : BIG} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink`}>
              <Icon name="camera" className="h-7 w-7" />{t(photo ? "photo.again" : "photo.take")}
              <input type="file" accept="image/*" capture="environment" className="sr-only"
                onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {photo ? <button type="button" className={BIG} onClick={() => take(result, photo.blob)}>{t(`confirm.${result.action}`)}</button> : null}
          </>
        ) : result?.state === "blocked" ? (
          <p role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 text-xl font-semibold text-danger">{t(`block.${result.block}`)}</p>
        ) : done ? (
          <p role="status" className="rounded-xl border border-success bg-success-soft p-4 text-xl font-semibold text-success">
            ✓ {t(`done.${done.action}`, { ref: done.reference })}
          </p>
        ) : problem ? (
          <p role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 text-xl font-semibold text-danger">{t(problem)}</p>
        ) : null}
        <button type="button" className={result?.state === "ok" ? "btn-outline min-h-12" : BIG} onClick={reset}>{t(result?.state === "ok" ? "cancel" : "next")}</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <button type="button" className="btn-primary min-h-28 w-full flex-col text-2xl" onClick={() => setScan(true)}>
        <Icon name="camera" className="h-10 w-10" />{t("scan")}
      </button>
      <form className="surface flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); find(String(new FormData(e.currentTarget).get("code") ?? "")); }}>
        <label htmlFor="kiosk-code" className="text-lg font-semibold">{t("typeLabel")}</label>
        <input id="kiosk-code" name="code" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={30}
          aria-describedby="kiosk-code-hint" className={`${INPUT} uppercase tracking-wider`} />
        <p id="kiosk-code-hint" className="text-muted">{t("typeHint")}</p>
        <button type="submit" className="btn-outline min-h-14 text-lg">{t("typeSubmit")}</button>
      </form>
    </div>
  );
}
