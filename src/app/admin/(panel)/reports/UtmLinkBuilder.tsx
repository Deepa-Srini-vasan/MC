"use client";

import { useId, useState } from "react";
import { cleanCode, tagLink } from "@/lib/marketing/utm";

/** Builds a tagged store link for an Instagram bio, ad, poster QR code or influencer. Nothing is saved. */
export function UtmLinkBuilder({ siteUrl }: { siteUrl: string }) {
  const id = useId();
  const [base, setBase] = useState(siteUrl + "/");
  const [source, setSource] = useState("");
  const [medium, setMedium] = useState("");
  const [campaign, setCampaign] = useState("");
  const [copied, setCopied] = useState(false);

  let error: string | null = null;
  let link = "";
  try {
    const u = new URL(base.trim());
    if (u.origin !== new URL(siteUrl).origin) error = `Use a page on ${new URL(siteUrl).host}`;
    else if (!cleanCode(source)) error = "Enter a source, e.g. instagram";
    else link = tagLink(u.toString(), { source, medium: medium || "", campaign }, u.origin);
  } catch {
    error = "Enter the full page address, starting with http";
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <details className="rounded-xl border border-line p-4">
      <summary className="cursor-pointer text-sm font-semibold">UTM link builder</summary>
      <div className="mt-3 grid gap-3">
        <p className="text-xs text-ink-soft">Make a link for an ad, Instagram bio, influencer or poster QR code. Orders from it show here under its source / medium / campaign. Use lowercase words with dashes (they are cleaned up for you).</p>
        <div>
          <label htmlFor={`${id}-b`} className="label">Store page</label>
          <input id={`${id}-b`} className="input" value={base} onChange={(e) => setBase(e.target.value)} placeholder={`${siteUrl}/c/ragi`} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-s`} className="label">Source</label>
            <input id={`${id}-s`} className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="instagram" list={`${id}-sl`} />
            <datalist id={`${id}-sl`}>{["instagram", "facebook", "google", "youtube", "whatsapp", "influencer", "qr-poster", "newsletter"].map((x) => <option key={x} value={x} />)}</datalist>
          </div>
          <div>
            <label htmlFor={`${id}-m`} className="label">Medium</label>
            <input id={`${id}-m`} className="input" value={medium} onChange={(e) => setMedium(e.target.value)} placeholder="social" list={`${id}-ml`} />
            <datalist id={`${id}-ml`}>{["social", "cpc", "paid-social", "email", "qr", "influencer", "referral"].map((x) => <option key={x} value={x} />)}</datalist>
          </div>
          <div>
            <label htmlFor={`${id}-c`} className="label">Campaign</label>
            <input id={`${id}-c`} className="input" value={campaign} onChange={(e) => setCampaign(e.target.value)} placeholder="diwali-sale" />
          </div>
        </div>
        {error ? (
          <p className="text-xs text-ink-soft" role="status">{error}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-leaf-50 px-3 py-2 text-xs">{link}</code>
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </div>
        )}
      </div>
    </details>
  );
}
