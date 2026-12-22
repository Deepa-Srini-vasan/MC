"use client";

import { useEffect, useRef, useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { updateProfilePhoto } from "../actions";
import { useT } from "@/i18n/client";

/** Edit profile → profile photo: pick a picture, see it right away, then save (or remove the current one). */
export function ProfilePhoto({ url, initial }: { url: string | null; initial: string }) {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(updateProfilePhoto);
  const [preview, setPreview] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Drop the local preview once the server has the new photo (or on unmount).
  useEffect(() => { if (state?.ok) { setPreview(null); if (input.current) input.current.value = ""; } }, [state]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const shown = preview ?? url;
  return (
    <section id="photo" className="card grid scroll-mt-28 gap-4 p-5 sm:p-6" aria-labelledby="photo-h">
      <div className="grid gap-1">
        <h2 id="photo-h" className="text-lg font-bold">{t("account.photo.title")}</h2>
        <p className="text-sm text-ink-soft">{t("account.photo.help")}</p>
      </div>
      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-5">
        <button type="button" onClick={() => input.current?.click()} className="group relative h-28 w-28 shrink-0 overflow-hidden rounded-full bg-gradient-to-br from-grain-300 to-grain-600 ring-4 ring-white shadow-[0_10px_22px_-12px_rgba(40,32,20,.6)]" aria-label={shown ? t("account.photo.change") : t("account.photo.choose")}>
          {shown
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={shown} alt={t("account.photo.alt")} className="h-full w-full object-cover" />
            : <span aria-hidden className="grid h-full w-full place-items-center text-4xl font-bold text-ink">{initial}</span>}
          <span aria-hidden className="absolute inset-x-0 bottom-0 bg-leaf-900/70 py-1 text-center text-[11px] font-bold text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">{shown ? t("account.photo.change") : t("account.photo.choose")}</span>
        </button>
        <div className="grid min-w-0 flex-1 basis-56 gap-2">
          <input ref={input} type="file" name="photo" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1}
            onChange={(e) => { const f = e.target.files?.[0]; setPreview(f ? URL.createObjectURL(f) : null); }} />
          <div className="flex flex-wrap gap-2">
            {preview ? (
              <>
                <button className="btn-primary rounded-full px-5" disabled={pending}>{pending ? t("account.photo.saving") : t("account.photo.save")}</button>
                <button type="button" className="btn-ghost rounded-full px-4" disabled={pending} onClick={() => { setPreview(null); if (input.current) input.current.value = ""; }}>{t("account.alerts.cancel")}</button>
              </>
            ) : (
              <>
                <button type="button" className="btn-ghost rounded-full px-4" onClick={() => input.current?.click()}>{url ? t("account.photo.change") : t("account.photo.choose")}</button>
                {url && <button name="remove" value="1" className="rounded-full px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50" disabled={pending}>{t("account.photo.remove")}</button>}
              </>
            )}
          </div>
          {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
          {state?.ok && <p role="status" className="text-sm font-semibold text-leaf-700">{state.ok}</p>}
        </div>
      </form>
    </section>
  );
}
