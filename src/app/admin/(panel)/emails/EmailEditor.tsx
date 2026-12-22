"use client";

import { useMemo, useRef, useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { EMAIL_LIMITS, renderEmail, sampleVars, unknownVars, type EmailContent, type EmailKey } from "@/lib/messaging/emailTemplates";
import { saveEmailTemplate } from "../../emailActions";

type Field = keyof EmailContent;

/** Wording on the left, the email as customers see it (with sample details) on the right, updated as you type. */
export function EmailEditor({ emailKey, initial, defaults, enabled, marketing, vars, siteUrl, readOnly, testTo }: {
  emailKey: EmailKey;
  initial: EmailContent;
  defaults: EmailContent;
  enabled: boolean;
  marketing: boolean;
  vars: { name: string; label: string; url: boolean }[];
  siteUrl: string;
  readOnly: boolean;
  testTo: string;
}) {
  const [state, onSubmit, pending] = useServerForm(saveEmailTemplate);
  const [c, setC] = useState<EmailContent>(initial);
  const [on, setOn] = useState(enabled);
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  const [lastField, setLastField] = useState<Field>("body");
  const refs = { subject: useRef<HTMLInputElement>(null), preheader: useRef<HTMLInputElement>(null), body: useRef<HTMLTextAreaElement>(null), buttonText: useRef<HTMLInputElement>(null), buttonLink: useRef<HTMLInputElement>(null) };

  const set = (k: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC((p) => ({ ...p, [k]: e.target.value }));
  const email = useMemo(() => renderEmail(c, { siteUrl, vars: sampleVars(siteUrl), unsubscribeUrl: marketing ? `${siteUrl}/unsubscribe/sample` : undefined }), [c, siteUrl, marketing]);
  const bad = unknownVars(emailKey, c);
  const changed = JSON.stringify(c) !== JSON.stringify(initial) || on !== enabled;

  /** Puts {{var}} at the cursor of the field last typed in (link variables go in the button link). */
  const insert = (v: { name: string; url: boolean }) => {
    const field: Field = v.url && lastField !== "body" ? "buttonLink" : lastField;
    const el = refs[field].current;
    const tag = `{{${v.name}}}`;
    const cur = c[field];
    const [a, b] = el ? [el.selectionStart ?? cur.length, el.selectionEnd ?? cur.length] : [cur.length, cur.length];
    const next = field === "buttonLink" ? tag : cur.slice(0, a) + tag + cur.slice(b);
    setC((p) => ({ ...p, [field]: next }));
    requestAnimationFrame(() => { el?.focus(); const pos = field === "buttonLink" ? tag.length : a + tag.length; el?.setSelectionRange(pos, pos); });
  };

  const count = (k: Field) => <span className={`text-xs ${c[k].length > EMAIL_LIMITS[k] ? "text-red-700" : "text-ink-soft"}`}>{c[k].length}/{EMAIL_LIMITS[k]}</span>;

  return (
    <form onSubmit={onSubmit} className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <input type="hidden" name="key" value={emailKey} />
      <fieldset disabled={readOnly} className="grid gap-5">
        <section className="card grid gap-4 p-5">
          <div>
            <div className="flex items-baseline justify-between"><label htmlFor="e-subject" className="label">Subject</label>{count("subject")}</div>
            <input id="e-subject" ref={refs.subject} name="subject" value={c.subject} onChange={set("subject")} onFocus={() => setLastField("subject")} className="input" required />
          </div>
          <div>
            <div className="flex items-baseline justify-between"><label htmlFor="e-pre" className="label">Preview text (optional)</label>{count("preheader")}</div>
            <input id="e-pre" ref={refs.preheader} name="preheader" value={c.preheader} onChange={set("preheader")} onFocus={() => setLastField("preheader")} className="input" aria-describedby="e-pre-help" />
            <p id="e-pre-help" className="mt-1 text-xs text-ink-soft">Shown next to the subject in most inboxes.</p>
          </div>
          <div>
            <div className="flex items-baseline justify-between"><label htmlFor="e-body" className="label">Email text</label>{count("body")}</div>
            <textarea id="e-body" ref={refs.body} name="body" value={c.body} onChange={set("body")} onFocus={() => setLastField("body")} rows={14} className="input font-mono text-sm leading-relaxed" required aria-describedby="e-body-help" />
            <p id="e-body-help" className="mt-1 text-xs text-ink-soft">**bold**, *italic*, [link text](https://…), lines starting with - or 1. for lists, &gt; for a highlighted tip, # for a heading. Leave a blank line between paragraphs.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-baseline justify-between"><label htmlFor="e-btn" className="label">Button text (optional)</label>{count("buttonText")}</div>
              <input id="e-btn" ref={refs.buttonText} name="buttonText" value={c.buttonText} onChange={set("buttonText")} onFocus={() => setLastField("buttonText")} className="input" />
            </div>
            <div>
              <label htmlFor="e-link" className="label">Button link</label>
              <input id="e-link" ref={refs.buttonLink} name="buttonLink" value={c.buttonLink} onChange={set("buttonLink")} onFocus={() => setLastField("buttonLink")} className="input" placeholder="{{link}} or /recipes" />
            </div>
          </div>
          <div>
            <p className="label">Insert a variable</p>
            <div className="flex flex-wrap gap-2">
              {vars.map((v) => (
                <button key={v.name} type="button" onClick={() => insert(v)} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-bold hover:bg-paper" title={v.label}>
                  {`{{${v.name}}}`} <span className="font-normal text-ink-soft">{v.label}</span>
                </button>
              ))}
            </div>
            {bad.length > 0 && <p role="alert" className="mt-2 text-sm text-red-700">This email can&apos;t fill {bad.map((b) => `{{${b}}}`).join(", ")}.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="text-sm text-ink-soft underline" onClick={() => setC(defaults)}>Use the built-in wording</button>
            {JSON.stringify(c) !== JSON.stringify(initial) && <button type="button" className="text-sm text-ink-soft underline" onClick={() => setC(initial)}>Undo my changes</button>}
          </div>
        </section>

        <section className="card grid gap-4 p-5">
          {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
          {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
          <label className="flex items-center gap-3 text-sm font-bold">
            <input type="checkbox" name="enabled" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-5 w-5" />
            Send this email to customers
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button name="intent" value="save" className="btn-primary disabled:opacity-50" disabled={pending || bad.length > 0}>{pending ? "Saving…" : "Save"}</button>
            {changed && <span className="text-xs text-ink-soft">Unsaved changes</span>}
          </div>
          <div className="grid gap-2 border-t border-line pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label htmlFor="e-test" className="label">Send a test to</label>
              <input id="e-test" name="testTo" type="email" defaultValue={testTo} className="input" placeholder="you@yourcompany.in" autoComplete="email" />
            </div>
            <button name="intent" value="test" className="btn-ghost disabled:opacity-50" disabled={pending || bad.length > 0}>Send test</button>
            <p className="text-xs text-ink-soft sm:col-span-2">Uses this wording with sample details, without saving it.</p>
          </div>
        </section>
        {readOnly && <p className="text-sm text-ink-soft">Only admins and managers can change customer emails.</p>}
      </fieldset>

      <section className="card grid gap-3 p-4 xl:sticky xl:top-4" aria-labelledby="e-prev-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="e-prev-h" className="font-bold">Preview <span className="text-sm font-normal text-ink-soft">with sample details</span></h2>
          <div role="group" aria-label="Preview width" className="flex rounded-full border border-line p-0.5 text-xs font-bold">
            {(["desktop", "phone"] as const).map((w) => (
              <button key={w} type="button" aria-pressed={width === w} onClick={() => setWidth(w)} className={`rounded-full px-3 py-1 ${width === w ? "bg-leaf-700 text-white" : "text-ink-soft"}`}>{w === "desktop" ? "Computer" : "Phone"}</button>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-white px-3 py-2 text-sm">
          <p className="truncate"><span className="text-ink-soft">Subject: </span><b>{email.subject || "(no subject)"}</b></p>
          {email.preheader && <p className="truncate text-xs text-ink-soft">{email.preheader}</p>}
        </div>
        <div className="flex justify-center overflow-hidden rounded-xl bg-line/40 p-2">
          {/* sandboxed without scripts: the preview can't run code or navigate this page (same-origin only so the logo passes the image rules). */}
          <iframe title="Email preview" sandbox="allow-same-origin" srcDoc={email.html} className="h-[640px] rounded-lg bg-white transition-[width]" style={{ width: width === "phone" ? 375 : "100%" }} />
        </div>
      </section>
    </form>
  );
}
