"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import { embedUrl, thumbUrl, type VideoRef } from "@/lib/catalog/productVideoRules";

export type StoreVideo = VideoRef & { id: string; title: string };

/**
 * Product videos under the photo. Each shows a still (or the product colour) with a play button; the
 * YouTube / Vimeo player is only loaded after the shopper presses play, so nothing is sent to them before.
 */
export function ProductVideos({ videos, color }: { videos: StoreVideo[]; color: string }) {
  const t = useT();
  const [playing, setPlaying] = useState<string | null>(null);
  if (!videos.length) return null;
  const current = videos.find((v) => v.id === playing);
  return (
    <section aria-labelledby="pv-h" className="grid gap-2">
      <h2 id="pv-h" className="text-sm font-bold">{t("product.videos.heading")}</h2>
      {current && (
        <div className="grid gap-1">
          <div className="relative aspect-video overflow-hidden rounded-2xl bg-black">
            {current.provider === "MP4" ? (
              <video src={current.ref} controls autoPlay playsInline preload="metadata" className="h-full w-full" title={current.title} />
            ) : (
              <iframe
                src={embedUrl(current)}
                title={current.title}
                className="absolute inset-0 h-full w-full"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            )}
          </div>
          <button type="button" onClick={() => setPlaying(null)} className="justify-self-end text-xs text-ink-soft underline">{t("product.videos.close")}</button>
        </div>
      )}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {videos.map((v) => {
          const thumb = thumbUrl(v);
          return (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => setPlaying(v.id)}
                aria-pressed={playing === v.id}
                aria-label={t("product.videos.play", { title: v.title })}
                className="group grid w-full gap-1 text-left"
              >
                <span className="relative block aspect-video overflow-hidden rounded-xl" style={{ background: color }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {thumb && <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
                  <span className="absolute inset-0 grid place-items-center" aria-hidden>
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white transition group-hover:scale-110">▶</span>
                  </span>
                </span>
                <span className="line-clamp-2 text-xs font-semibold">{v.title}</span>
                <span className="text-[11px] text-ink-faint">{t(`product.videos.from.${v.provider}`)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
