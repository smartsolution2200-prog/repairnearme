"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/site/Icon";

/** The computer's camera in a window: take one or more pictures, then close. Phones open their own camera instead. */
export default function CameraDialog({ onPicture, onClose, full, busy, status }: {
  onPicture: (file: File) => void; onClose: () => void; full: boolean; busy: boolean; status: string;
}) {
  const t = useTranslations("Tasks.camera");
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "on" | "failed">("starting");

  useEffect(() => {
    const box = dialog.current!;
    if (!box.open) box.showModal();
    let stopped = false;
    let stream: MediaStream | null = null;
    const start = async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (stopped) return s.getTracks().forEach((x) => x.stop());
        stream = s;
        video.current!.srcObject = s;
        await video.current!.play();
        if (!stopped) setState("on");
      } catch {
        if (!stopped) setState("failed");
      }
    };
    void start();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((x) => x.stop());
    };
  }, []);

  function take() {
    const v = video.current!;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    canvas.toBlob((b) => { if (b) onPicture(new File([b], "camera.jpg", { type: "image/jpeg" })); }, "image/jpeg", 0.9);
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-label={t("title")}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-card bg-background p-4 text-foreground shadow-2xl backdrop:bg-black/60">
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        {state === "failed" ? <p role="alert" className="alert-info">{t("failed")}</p> : (
          <video ref={video} muted playsInline aria-label={t("preview")} className="aspect-video w-full rounded-xl bg-black object-contain" />
        )}
        <p role="status" className="min-h-5 text-sm font-semibold">{state === "starting" ? t("starting") : status}</p>
        <div className="flex flex-wrap gap-3">
          {state === "failed" ? null : (
            <button type="button" onClick={take} disabled={state !== "on" || full || busy} className="btn-primary min-h-12 flex-1 disabled:opacity-60">
              <Icon name="camera" className="h-5 w-5" />{t("take")}
            </button>
          )}
          <button type="button" onClick={() => dialog.current?.close()} className="btn-outline min-h-12 flex-1">{t("done")}</button>
        </div>
      </div>
    </dialog>
  );
}
