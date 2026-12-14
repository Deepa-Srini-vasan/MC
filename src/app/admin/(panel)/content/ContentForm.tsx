"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { saveStoreContent } from "../../setupActions";

type Values = {
  phone: string; whatsapp: string; email: string; address: string; hours: string;
  bannerOn: boolean; bannerText: string; bannerLink: string; bannerColor: string;
  trackingOn: boolean; ga4Id: string; metaPixelId: string;
};
type ColorOption = { value: string; label: string; className: string };

export function ContentForm({ values, colors, defaultAddress }: { values: Values; colors: ColorOption[]; defaultAddress: string }) {
  const [state, onSubmit, pending] = useServerForm(saveStoreContent);
  const [text, setText] = useState(values.bannerText);
  const [color, setColor] = useState(values.bannerColor);
  const [on, setOn] = useState(values.bannerOn);
  const preview = colors.find((c) => c.value === color) ?? colors[0];

  return (
    <form onSubmit={onSubmit} className="grid gap-6">
      <fieldset className="card grid gap-4 p-5">
        <legend className="sr-only">Contact details</legend>
        <h2 className="font-bold">Contact details</h2>
        <p className="-mt-2 text-sm text-ink-soft">Shown in the storefront footer. Leave a field empty to hide it. The company name, MM Nutri Foodzee Pvt Ltd, always shows and can’t be changed here.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="c-phone" className="label">Store phone</label>
            <input id="c-phone" name="phone" defaultValue={values.phone} className="input tnum" inputMode="tel" maxLength={20} placeholder="+91 98765 43210" />
          </div>
          <div>
            <label htmlFor="c-wa" className="label">WhatsApp number</label>
            <input id="c-wa" name="whatsapp" defaultValue={values.whatsapp} className="input tnum" inputMode="numeric" maxLength={14} placeholder="98765 43210" aria-describedby="c-wa-hint" />
            <p id="c-wa-hint" className="mt-1 text-xs text-ink-soft">10-digit Indian mobile. Customers get a “Chat on WhatsApp” link.</p>
          </div>
          <div>
            <label htmlFor="c-email" className="label">Support email</label>
            <input id="c-email" name="email" type="email" defaultValue={values.email} className="input" maxLength={120} placeholder="hello@milletsclub.in" />
          </div>
          <div>
            <label htmlFor="c-hours" className="label">Support hours</label>
            <input id="c-hours" name="hours" defaultValue={values.hours} className="input" maxLength={80} placeholder="Mon–Sat, 10 am – 6 pm" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="c-address" className="label">Address</label>
            <input id="c-address" name="address" defaultValue={values.address} className="input" maxLength={160} aria-describedby="c-addr-hint" />
            <p id="c-addr-hint" className="mt-1 text-xs text-ink-soft">Shown under the company name. Empty uses “{defaultAddress}”.</p>
          </div>
        </div>
      </fieldset>

      <fieldset className="card grid gap-4 p-5">
        <legend className="sr-only">Announcement bar</legend>
        <h2 className="font-bold">Announcement bar</h2>
        <p className="-mt-2 text-sm text-ink-soft">A slim strip above the header on every storefront page, e.g. a sale or a delivery delay.</p>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="bannerOn" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-4 w-4 accent-leaf-700" />
          Show the announcement bar
        </label>
        <div>
          <label htmlFor="c-btext" className="label">Message</label>
          <input id="c-btext" name="bannerText" value={text} onChange={(e) => setText(e.target.value)} className="input" maxLength={140} placeholder="Pongal sale: 15% off all health mixes till 15 Jan" aria-describedby="c-btext-count" />
          <p id="c-btext-count" className="mt-1 text-xs text-ink-soft">{140 - text.length} characters left</p>
        </div>
        <div>
          <label htmlFor="c-blink" className="label">Link (optional)</label>
          <input id="c-blink" name="bannerLink" defaultValue={values.bannerLink} className="input" maxLength={300} placeholder="/c/kids-health-mix" aria-describedby="c-blink-hint" />
          <p id="c-blink-hint" className="mt-1 text-xs text-ink-soft">A page on this site starting with / , or a full https:// address.</p>
        </div>
        <fieldset className="grid gap-2">
          <legend className="label">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {colors.map((c) => (
              <label key={c.value} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50">
                <input type="radio" name="bannerColor" value={c.value} checked={color === c.value} onChange={() => setColor(c.value)} className="accent-leaf-700" />
                <span className={`h-4 w-6 rounded ${c.className}`} aria-hidden />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <p className="label">Preview</p>
          <div className={`rounded-lg px-4 py-1.5 text-center text-sm font-bold ${preview.className} ${on ? "" : "opacity-50"}`}>
            {text || "Your message here"}
          </div>
          {!on && <p className="mt-1 text-xs text-ink-soft">The bar is off, so customers won’t see it.</p>}
        </div>
      </fieldset>

      <fieldset className="card grid gap-4 p-5">
        <legend className="sr-only">Tracking</legend>
        <h2 className="font-bold">Tracking</h2>
        <p className="-mt-2 text-sm text-ink-soft">
          Google Analytics and Meta (Facebook/Instagram) Pixel. They load only for customers who tap “Accept analytics” on the cookie banner, and never receive names, phone numbers, emails or addresses, just pages viewed, products, cart and order values.
        </p>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="trackingOn" defaultChecked={values.trackingOn} className="h-4 w-4 accent-leaf-700" />
          Turn on tracking (shows the cookie banner on the store)
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="c-ga4" className="label">Google Analytics 4 measurement id</label>
            <input id="c-ga4" name="ga4Id" defaultValue={values.ga4Id} className="input font-mono uppercase" maxLength={20} placeholder="G-ABC123XYZ" pattern="[Gg]-[A-Za-z0-9]{4,15}" aria-describedby="c-ga4-hint" />
            <p id="c-ga4-hint" className="mt-1 text-xs text-ink-soft">GA4 → Admin → Data streams → your web stream. Starts with G-. Leave empty to skip.</p>
          </div>
          <div>
            <label htmlFor="c-pixel" className="label">Meta Pixel id</label>
            <input id="c-pixel" name="metaPixelId" defaultValue={values.metaPixelId} className="input font-mono" inputMode="numeric" maxLength={20} placeholder="123456789012345" pattern="\d{8,20}" aria-describedby="c-pixel-hint" />
            <p id="c-pixel-hint" className="mt-1 text-xs text-ink-soft">Meta Events Manager → Data sources. Digits only. Leave empty to skip.</p>
          </div>
        </div>
      </fieldset>

      <div className="grid gap-3">
        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
        {state?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>}
        <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save store info"}</button>
      </div>
    </form>
  );
}
