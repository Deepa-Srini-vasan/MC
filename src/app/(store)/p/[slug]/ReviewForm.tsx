"use client";

import Link from "next/link";
import { useState } from "react";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/i18n/apiError";
import { rich } from "@/components/product/rich";

export function ReviewForm({ productId, loggedIn, photoPoints }: { productId: string; loggedIn: boolean; photoPoints: number }) {
  const t = useT();
  const [rating, setRating] = useState(5);
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [state, setState] = useState<"idle" | "sending" | "done" | string>("idle");

  if (!loggedIn) {
    return <p className="text-sm text-ink-soft">{rich(t("product.reviewForm.loginToReview"), "link", <Link href="/login" className="font-semibold text-leaf-700 underline">{t("product.reviewForm.loginLink")}</Link>)}</p>;
  }
  if (state === "done") {
    return (
      <p className="rounded-lg bg-leaf-50 p-4 text-sm text-leaf-800">
        {t("product.reviewForm.thanks")}{photos.length > 0 && photoPoints > 0 ? ` ${t("product.reviewForm.photoPoints", { count: photoPoints })}` : ""}
      </p>
    );
  }

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(e.target.files ?? []);
    e.target.value = "";
    const next = [...photos];
    for (const f of chosen) {
      if (next.length >= 3) break;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setState(t("product.reviewForm.badType")); continue; }
      if (f.size > 5 * 1024 * 1024) { setState(t("product.reviewForm.tooBig")); continue; }
      next.push({ file: f, url: URL.createObjectURL(f) });
    }
    setPhotos(next);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fd = new FormData();
    fd.set("productId", productId);
    fd.set("rating", String(rating));
    fd.set("title", String(form.get("title") ?? ""));
    fd.set("body", String(form.get("body") ?? ""));
    photos.forEach((p) => fd.append("photos", p.file));
    setState("sending");
    const res = await fetch("/api/reviews", { method: "POST", body: fd }).catch(() => null);
    if (!res) return setState(t("common.networkError"));
    const j = await res.json().catch(() => ({}));
    setState(res.ok ? "done" : apiErrorText(t, j, t("product.reviewForm.saveFailed")));
  }

  return (
    <form onSubmit={submit} className="card grid max-w-xl gap-3 p-5">
      <h3 className="font-bold">{t("product.reviewForm.title")}</h3>
      <div className="flex gap-1" role="radiogroup" aria-label={t("product.reviewForm.rating")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={t("product.reviewForm.stars", { count: n })} onClick={() => setRating(n)}
            className={`grid h-11 w-11 place-items-center text-2xl ${n <= rating ? "text-grain-500" : "text-line"}`}>★</button>
        ))}
      </div>
      <label htmlFor="rt" className="sr-only">{t("product.reviewForm.titleLabel")}</label>
      <input id="rt" name="title" className="input" placeholder={t("product.reviewForm.titlePh")} maxLength={80} />
      <label htmlFor="rb" className="sr-only">{t("product.reviewForm.bodyLabel")}</label>
      <textarea id="rb" name="body" className="input min-h-24" placeholder={t("product.reviewForm.bodyPh")} required minLength={10} maxLength={1000} />
      <div className="grid gap-2">
        <span className="text-sm">{t("product.reviewForm.addPhotos")} <span className="text-ink-faint">{photoPoints ? t("product.reviewForm.photosHintPoints", { count: photoPoints }) : t("product.reviewForm.photosHint")}</span></span>
        <div className="flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <div key={p.url} className="relative h-20 w-20 overflow-hidden rounded-lg border border-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={t("product.reviewForm.photoAlt", { n: i + 1 })} className="h-full w-full object-cover" />
              <button type="button" aria-label={t("product.reviewForm.removePhoto", { n: i + 1 })} onClick={() => setPhotos((ps) => ps.filter((x) => x !== p))}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-ink/70 text-xs text-white">×</button>
            </div>
          ))}
          {photos.length < 3 && (
            <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border border-dashed border-leaf-500 text-2xl text-leaf-700 hover:bg-leaf-50">
              +<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={pick} className="sr-only" aria-label={t("product.reviewForm.addPhotos")} />
            </label>
          )}
        </div>
      </div>
      {state !== "idle" && state !== "sending" && <p className="text-sm text-red-700">{state}</p>}
      <button className="btn-primary justify-self-start" disabled={state === "sending"}>{state === "sending" ? t("product.reviewForm.sending") : t("product.reviewForm.submit")}</button>
    </form>
  );
}
