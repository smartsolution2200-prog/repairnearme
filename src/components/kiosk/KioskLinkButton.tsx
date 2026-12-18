"use client";

import { useActionState } from "react";
import CopyButton from "@/components/admin/CopyButton";
import { PendingButton } from "@/components/site/PendingButton";
import { type KioskLinkState, createKioskLink } from "@/lib/kiosk/admin-actions";
import QrImage from "./QrImage";

type Texts = { create: string; working: string; warning: string; once: string; qr: string; copy: string; copied: string; error: string };

/** Makes the kiosk's app link and shows it once, as a QR code and as text to copy. */
export default function KioskLinkButton({ id, locale, hasKey, texts }: { id: string; locale: string; hasKey: boolean; texts: Texts }) {
  const [state, action] = useActionState(createKioskLink, {} as KioskLinkState);
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="locale" value={locale} />
        <PendingButton className="btn-secondary" pendingLabel={texts.working}>{texts.create}</PendingButton>
        {hasKey && !state.link ? <span className="text-sm text-muted">{texts.warning}</span> : null}
      </form>
      <div aria-live="polite">
        {state.error ? <p className="text-danger">{texts.error}</p> : null}
        {state.link && state.qr ? (
          <div className="flex flex-col gap-3 rounded-card border-2 border-primary p-4">
            <p className="font-semibold">{texts.once}</p>
            <QrImage data={state.qr} label={texts.qr} className="h-64 w-64 max-w-full" />
            <p className="break-all font-mono text-xs">{state.link}</p>
            <div><CopyButton text={state.link} label={texts.copy} done={texts.copied} /></div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
