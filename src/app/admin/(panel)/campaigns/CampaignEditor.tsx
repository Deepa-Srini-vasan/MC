"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useServerForm } from "@/components/useServerForm";
import { MESSAGE_MAX, PLACEHOLDERS, checkLink, renderMessage, smsParts } from "@/lib/marketing/campaignText";
import type { Segment } from "@/lib/marketing/segmentRules";
import { previewAudience, saveCampaign } from "../../campaignActions";
import { SegmentBuilder, type Choices } from "./SegmentBuilder";

type Sample = { id: string; name: string; phone: string; tier: string; points: number };
type Initial = { id?: string; name: string; channel: string; segment: Segment; message: string; couponCode: string; link: string; status: string; scheduledAt: string };

const FALLBACK_SAMPLE: Sample = { id: "", name: "Priya Raman", phone: "98xxxxxx10", tier: "GOLD", points: 120 };
const PLACEHOLDER_HELP: Record<string, string> = {
  first_name: "First name", name: "Full name", points: "Points balance", tier: "Loyalty tier", coupon: "Coupon code", link: "Your link",
};

export function CampaignEditor({ initial, choices, coupons, canSend, siteUrl, minSchedule }: {
  initial: Initial;
  choices: Choices;
  coupons: { code: string; description: string }[];
  canSend: boolean;
  siteUrl: string;
  minSchedule: string;
}) {
  const [state, onSubmit, pending] = useServerForm(saveCampaign);
  const [name, setName] = useState(initial.name);
  const [channel, setChannel] = useState(initial.channel);
  const [segment, setSegment] = useState<Segment>(initial.segment);
  const [message, setMessage] = useState(initial.message);
  const [coupon, setCoupon] = useState(initial.couponCode);
  const [link, setLink] = useState(initial.link);
  const [when, setWhen] = useState(initial.scheduledAt);
  const [audience, setAudience] = useState<{ count: number; sample: Sample[]; error?: string } | null>(null);
  const [counting, startCount] = useTransition();
  const msgRef = useRef<HTMLTextAreaElement>(null);
  const segJson = JSON.stringify(segment);

  // Live audience count (debounced)
  useEffect(() => {
    const t = setTimeout(() => startCount(async () => setAudience(await previewAudience(segJson))), 400);
    return () => clearTimeout(t);
  }, [segJson]);

  const sample = audience?.sample[0] ?? FALLBACK_SAMPLE;
  const fullLink = link ? (link.startsWith("/") ? `${siteUrl}${link}` : link) : "";
  const preview = useMemo(
    () => renderMessage(message || "…", { name: sample.name || null, points: sample.points, tier: sample.tier, coupon: coupon || null, link: fullLink, optout: `${siteUrl}/unsubscribe/3f9a1c7e5b2d4a6f8e0c1b3d5f7a9c2e` }),
    [message, sample, coupon, fullLink, siteUrl],
  );
  const sms = smsParts(preview);
  const linkError = link ? checkLink(link) : null;
  const missing = [message.includes("{coupon}") && !coupon && "{coupon} is used but no coupon is chosen", message.includes("{link}") && !link && "{link} is used but no link is set"].filter(Boolean) as string[];
  const editable = initial.status === "DRAFT" || initial.status === "SCHEDULED";

  const insert = (ph: string) => {
    const el = msgRef.current;
    const tag = `{${ph}}`;
    if (!el) return setMessage((m) => m + tag);
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const next = message.slice(0, a) + tag + message.slice(b);
    setMessage(next.slice(0, MESSAGE_MAX));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); });
  };

  const channelName = channel === "SMS" ? "SMS" : "WhatsApp";
  const count = audience?.count ?? 0;

  return (
    <form onSubmit={onSubmit} aria-busy={pending} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="segment" value={segJson} />

      <div className="grid content-start gap-6">
        <section className="card grid gap-4 p-5">
          <h2 className="font-bold">1. Name and channel</h2>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div>
              <label htmlFor="c-name" className="label">Broadcast name (only staff see this)</label>
              <input id="c-name" name="name" className="input" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali ragi offer" disabled={!editable} />
            </div>
            <fieldset disabled={!editable}>
              <legend className="label">Send by</legend>
              <div className="flex gap-2">
                {[["WHATSAPP", "WhatsApp"], ["SMS", "SMS"]].map(([v, l]) => (
                  <label key={v} className={`pill cursor-pointer gap-1.5 border py-2 text-sm ${channel === v ? "border-leaf-500 bg-leaf-100 text-leaf-800" : "border-line bg-white text-ink-soft"}`}>
                    <input type="radio" name="channel" value={v} checked={channel === v} onChange={() => setChannel(v)} className="accent-leaf-700" />{l}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </section>

        <section className="card grid gap-4 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-bold">2. Who gets it</h2>
            <p className="text-sm" aria-live="polite">
              {counting && !audience ? "Counting…" : audience?.error ? <span className="text-red-700">{audience.error}</span> : (
                <><b className="tnum text-lg text-leaf-700">{count.toLocaleString("en-IN")}</b> customer{count === 1 ? "" : "s"}{counting && <span className="text-ink-faint"> · updating…</span>}</>
              )}
            </p>
          </div>
          <SegmentBuilder value={segment} onChange={setSegment} choices={choices} disabled={!editable} />
          <div className="grid gap-2 rounded-2xl bg-leaf-50 p-3">
            <p className="text-sm font-semibold">Sample of who&apos;ll get it</p>
            {audience && audience.sample.length === 0 && <p className="text-sm text-ink-soft">Nobody matches these rules yet.</p>}
            <ul className="grid gap-1 text-sm">
              {audience?.sample.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                  <a href={`/admin/customers/${s.id}`} className="font-semibold text-leaf-700 hover:underline" target="_blank" rel="noreferrer">{s.name || "Unnamed customer"}</a>
                  <span className="tnum text-ink-soft">{s.phone} · {s.tier.toLowerCase()} · {s.points} pts</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="card grid gap-4 p-5">
          <h2 className="font-bold">3. Message</h2>
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Insert a placeholder">
              <span className="text-xs font-semibold text-ink-soft">Insert:</span>
              {PLACEHOLDERS.map((p) => (
                <button key={p} type="button" disabled={!editable} onClick={() => insert(p)} title={PLACEHOLDER_HELP[p]} className="rounded-full border border-line bg-white px-2.5 py-1 font-mono text-xs hover:border-leaf-500">{`{${p}}`}</button>
              ))}
            </div>
            <label htmlFor="c-msg" className="sr-only">Message</label>
            <textarea id="c-msg" ref={msgRef} name="message" rows={6} required maxLength={MESSAGE_MAX} disabled={!editable} className="input leading-relaxed" value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={"Hi {first_name}! Our fresh ragi batch is here. Use {coupon} for 10% off this week: {link}"} aria-describedby="c-msg-help" />
            <p id="c-msg-help" className="flex flex-wrap justify-between gap-2 text-xs text-ink-soft">
              <span>The opt-out line <q>Reply STOP or tap (link) to stop offers</q> is always added at the end.</span>
              <span className="tnum">{message.length}/{MESSAGE_MAX} typed · {preview.length} with opt-out line{channel === "SMS" && ` · ${sms.parts} SMS part${sms.parts > 1 ? "s" : ""}${sms.unicode ? " (Unicode)" : ""}`}</span>
            </p>
            {missing.map((m) => <p key={m} className="text-sm text-red-700">{m}</p>)}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="c-coupon" className="label">Coupon (optional)</label>
              <select id="c-coupon" name="couponCode" className="input" value={coupon} onChange={(e) => setCoupon(e.target.value)} disabled={!editable}>
                <option value="">No coupon</option>
                {coupons.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.description}</option>)}
                {coupon && !coupons.some((c) => c.code === coupon) && <option value={coupon}>{coupon} (no longer active)</option>}
              </select>
            </div>
            <div>
              <label htmlFor="c-link" className="label">Link (optional)</label>
              <input id="c-link" name="link" className="input" value={link} onChange={(e) => setLink(e.target.value.trim())} placeholder="/c/ragi or https://…" disabled={!editable} aria-invalid={!!linkError} aria-describedby="c-link-help" />
              <p id="c-link-help" className={`mt-1 text-xs ${linkError ? "text-red-700" : "text-ink-soft"}`}>{linkError ?? "A store page starting with /, or a full https:// address."}</p>
            </div>
          </div>
        </section>

        {editable && (
          <section className="card grid gap-4 p-5">
            <h2 className="font-bold">4. Send</h2>
            {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
            {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
            <div className="flex flex-wrap gap-2">
              <button name="intent" value="draft" className="btn-ghost" disabled={pending}>{initial.status === "SCHEDULED" ? "Save changes" : "Save draft"}</button>
              <button name="intent" value="test" className="btn-ghost" disabled={pending}>Send test to my phone</button>
            </div>
            {canSend ? (
              <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
                <div className="grid content-start gap-2">
                  <label htmlFor="c-when" className="label">Schedule for (India time)</label>
                  <input id="c-when" name="scheduledAt" type="datetime-local" className="input" min={minSchedule} value={when} onChange={(e) => setWhen(e.target.value)} />
                  <button name="intent" value="schedule" className="btn-ghost justify-self-start disabled:cursor-not-allowed disabled:opacity-50" disabled={pending || !when}
                    onClick={(e) => { if (!window.confirm(`Schedule "${name || "this broadcast"}" for ${when.replace("T", " ")} (India time)? It goes to whoever matches the rules then (about ${count.toLocaleString("en-IN")} customers today).`)) e.preventDefault(); }}>
                    {initial.status === "SCHEDULED" ? "Change schedule" : "Schedule"}
                  </button>
                </div>
                <div className="grid content-start gap-2">
                  <p className="label">Or send now</p>
                  <p className="text-xs text-ink-soft">The first {Math.min(50, count)} go out straight away; the rest follow in batches every few minutes.</p>
                  <button name="intent" value="send" className="btn-primary justify-self-start disabled:cursor-not-allowed disabled:opacity-50" disabled={pending || count === 0 || !!linkError || missing.length > 0}
                    onClick={(e) => { if (!window.confirm(`Send "${name || "this broadcast"}" on ${channelName} to ${count.toLocaleString("en-IN")} customer${count === 1 ? "" : "s"} now?\n\nThis can't be undone.`)) e.preventDefault(); }}>
                    Send now to {count.toLocaleString("en-IN")}
                  </button>
                </div>
              </div>
            ) : (
              <p className="rounded-xl bg-grain-50 p-3 text-sm text-ink-soft">Only admins and managers can send or schedule. Save it as a draft and ask one of them to send it.</p>
            )}
          </section>
        )}
      </div>

      <aside className="grid content-start gap-3 lg:sticky lg:top-4" aria-label="Message preview">
        <div className="card grid gap-3 p-4">
          <p className="text-sm font-bold">Preview <span className="font-normal text-ink-soft">as {sample.name || "a customer"}</span></p>
          <div className={`rounded-2xl p-3 ${channel === "SMS" ? "bg-sky-50" : "bg-[#e7f8dc]"}`}>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{preview}</p>
            <p className="mt-1 text-right text-[11px] text-ink-faint">{channelName}</p>
          </div>
          <p className="text-xs text-ink-soft">Each customer gets their own name, points, tier and opt-out link.</p>
        </div>
      </aside>
    </form>
  );
}
