"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/** Android Chrome reads QR codes itself; elsewhere (iPhone) the small jsQR reader is loaded. */
async function makeReader(): Promise<(video: HTMLVideoElement) => Promise<string | null>> {
  const Native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.().catch((): string[] => []))?.includes("qr_code")) {
    const detector = new Native({ formats: ["qr_code"] });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height)?.data || null;
  };
}

/** The camera picture; calls onCode once with the first QR code it reads. */
export default function QrScanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const t = useTranslations("Kiosk");
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const found = useRef(onCode);
  useEffect(() => {
    found.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    const run = async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return s.getTracks().forEach((x) => x.stop());
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        const read = await makeReader();
        while (!stopped) {
          const text = v.videoWidth ? await read(v).catch(() => null) : null;
          if (text && !stopped) {
            stopped = true;
            navigator.vibrate?.(100);
            found.current(text);
            return;
          }
          await new Promise((r) => setTimeout(r, 150));
        }
      } catch {
        if (!stopped) setFailed(true);
      }
    };
    void run();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((x) => x.stop());
    };
  }, []);

  return (
    <div className="flex flex-col gap-3">
      {failed ? (
        <p role="alert" className="alert-info">{t("cameraFailed")}</p>
      ) : (
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video ref={video} muted playsInline aria-label={t("cameraLabel")} className="aspect-square w-full object-cover" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/90" />
        </div>
      )}
      <button type="button" onClick={onClose} className="btn-outline min-h-12 w-full">{t("cancel")}</button>
    </div>
  );
}
