"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { saveWelcomePopup } from "../../homeActions";
import type { WelcomePopupSettings } from "@/lib/content/storeContent";

type CouponOption = { code: string; description: string };

/** Admin → Store info & banner → Welcome pop-up (first-order coupon). */
export function WelcomePopupForm({ values, coupons }: { values: WelcomePopupSettings; coupons: CouponOption[] }) {
  const [state, onSubmit, pending] = useServerForm(saveWelcomePopup);
  const [on, setOn] = useState(values.on);
  const [headline, setHeadline] = useState(values.headline);
  const [text, setText] = useState(values.text);
  const [code, setCode] = useState(values.couponCode);
  const [removeImage, setRemoveImage] = useState(false);
  const missing = values.couponCode && !coupons.some((c) => c.code === values.couponCode);

  return (
    <form onSubmit={onSubmit} className="card grid gap-4 p-5" aria-labelledby="wp-h" aria-busy={pending}>
      <h2 id="wp-h" className="font-bold">Welcome pop-up</h2>
      <p className="-mt-2 text-sm text-ink-soft">
        A friendly pop-up with a coupon for first-time shoppers: visitors who aren’t signed in, or customers with no orders yet. It waits until the cookie banner is answered, never shows on checkout, payment, sign-in or account pages, and once closed stays away for the number of days you choose.
      </p>
      <fieldset disabled={pending} className="contents">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="popupOn" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-4 w-4 accent-leaf-700" />
          Show the welcome pop-up
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="wp-head" className="label">Headline</label>
            <input id="wp-head" name="popupHeadline" value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={80} className="input" placeholder="A royal welcome!" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="wp-text" className="label">Message</label>
            <textarea id="wp-text" name="popupText" value={text} onChange={(e) => setText(e.target.value)} maxLength={240} rows={2} className="input" />
          </div>
          <div>
            <label htmlFor="wp-code" className="label">Coupon</label>
            <select id="wp-code" name="popupCoupon" value={code} onChange={(e) => setCode(e.target.value)} className="input" aria-describedby="wp-code-h">
              <option value="">Choose an active coupon…</option>
              {missing && <option value={values.couponCode}>{values.couponCode} (no longer active)</option>}
              {coupons.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.description}</option>)}
            </select>
            <p id="wp-code-h" className="mt-1 text-xs text-ink-soft">Only active coupons are listed. Make one in Coupons first (e.g. “first order only”). If it expires, the pop-up stops showing.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="wp-delay" className="label">Delay (seconds)</label>
              <input id="wp-delay" name="popupDelay" type="number" min={0} max={120} defaultValue={values.delaySeconds} className="input tnum" />
            </div>
            <div>
              <label htmlFor="wp-days" className="label">Show again after (days)</label>
              <input id="wp-days" name="popupDays" type="number" min={1} max={365} defaultValue={values.againAfterDays} className="input tnum" />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="wp-img" className="label">Picture (optional)</label>
            <input type="hidden" name="popupImage" value={values.image} />
            <input id="wp-img" name="popupImageFile" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-leaf-50 file:px-4 file:py-2 file:font-bold file:text-leaf-800" aria-describedby="wp-img-h" />
            <p id="wp-img-h" className="mt-1 text-xs text-ink-soft">JPG, PNG or WebP up to 5 MB, shown across the top (16:9).</p>
            {values.image && (
              <div className="mt-2 flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={values.image} alt="Current pop-up picture" className={`h-14 w-24 rounded-lg object-cover ${removeImage ? "opacity-30" : ""}`} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="popupImageRemove" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} className="accent-leaf-700" /> Remove picture
                </label>
              </div>
            )}
          </div>
        </div>
        <div>
          <p className="label">Preview</p>
          <div className={`mx-auto grid max-w-xs gap-2 rounded-2xl border-2 border-grain-300 bg-[#fffaf0] p-4 text-center ${on ? "" : "opacity-50"}`}>
            <p className="text-lg font-extrabold">{headline || "Your headline"}</p>
            {text && <p className="text-sm text-ink-soft">{text}</p>}
            <p className="rounded-xl border-2 border-dashed border-grain-500 bg-grain-50 py-1.5 font-mono font-bold tracking-wider">{code || "CODE"}</p>
          </div>
          {!on && <p className="mt-1 text-center text-xs text-ink-soft">The pop-up is off, so customers won’t see it.</p>}
        </div>
        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
        {!state?.error && state?.message && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.message}</p>}
        <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save pop-up"}</button>
      </fieldset>
    </form>
  );
}
