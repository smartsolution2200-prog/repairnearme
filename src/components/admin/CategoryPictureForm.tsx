"use client";

import { type ChangeEvent, startTransition, useActionState, useState } from "react";
import { useLocale } from "next-intl";
import { type CategoryImageState, setCategoryImage } from "@/lib/admin/category-images-actions";
import { shrinkImage } from "@/lib/shrink-image";

/** Tiles are at most about 200 px wide; this stays sharp on every screen. */
const MAX_SIDE = 800;

export type PictureTexts = {
  choose: string; replace: string; remove: string; removeFor: string; working: string;
  saved: string; removed: string; errors: Record<NonNullable<CategoryImageState["error"]>, string>;
};

/** Choose a picture and it is saved at once; no extra button to press. */
export default function CategoryPictureForm({ id, hasImage, texts }: { id: string; hasImage: boolean; texts: PictureTexts }) {
  const locale = useLocale();
  const [state, action, pending] = useActionState(setCategoryImage, {} as CategoryImageState);
  const [preparing, setPreparing] = useState(false);
  const busy = pending || preparing;

  function send(values: Record<string, string | File>) {
    const data = new FormData();
    data.set("locale", locale);
    data.set("id", id);
    for (const [k, v] of Object.entries(values)) data.set(k, v);
    startTransition(() => action(data));
  }
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setPreparing(true);
    const image = await shrinkImage(file, MAX_SIDE, "image/webp");
    input.value = ""; // the same file can be picked again
    setPreparing(false);
    send({ image });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className={`btn-outline cursor-pointer text-sm focus-within:ring-2 focus-within:ring-primary ${busy ? "opacity-60" : ""}`}>
          {busy ? texts.working : hasImage ? texts.replace : texts.choose}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={pick} />
        </label>
        {hasImage ? (
          <button type="button" disabled={busy} onClick={() => send({ remove: "1" })} aria-label={texts.removeFor} className="link min-h-11 px-2 text-sm">
            {texts.remove}
          </button>
        ) : null}
      </div>
      <p role="status" className={`text-sm ${state.error ? "text-danger" : "text-success"}`}>
        {busy ? "" : state.error ? texts.errors[state.error] : state.done ? texts[state.done] : ""}
      </p>
    </div>
  );
}
