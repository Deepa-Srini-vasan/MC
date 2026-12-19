"use client";
import { useState } from "react";
import { useT } from "@/i18n/client";

/** Footer email sign-up (QA-093). The address gets a confirm link; nothing else is sent until it's tapped. */
export function NewsletterForm() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "sent" | "bad" | "failed">("idle");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const website = String(new FormData(e.currentTarget).get("website") ?? "");
    if (!consent || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim())) return setState("bad");
    setState("busy");
    const res = await fetch("/api/newsletter", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, consent, website }) }).catch(() => null);
    setState(res?.ok ? "sent" : res?.status === 400 ? "bad" : "failed");
  }
  if (state === "sent") return <p role="status" className="text-sm text-grain-200">{t("footer.newsletter.sent")}</p>;
  return (
    <form onSubmit={submit} className="grid gap-2" noValidate>
      <span className="font-display text-lg font-semibold text-grain-300">{t("footer.newsletter.title")}</span>
      <p className="text-sm text-white/70">{t("footer.newsletter.text")}</p>
      <div className="flex gap-2">
        <label htmlFor="nl-email" className="sr-only">{t("footer.newsletter.placeholder")}</label>
        <input id="nl-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("footer.newsletter.placeholder")} className="input min-w-0 flex-1 text-ink" />
        <button className="btn-primary shrink-0" disabled={state === "busy"}>{t("footer.newsletter.button")}</button>
      </div>
      {/* Left empty by people; bots that fill every field are dropped. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <label className="flex items-start gap-2 text-xs text-white/80">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-grain-300" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{t("footer.newsletter.consent")}</span>
      </label>
      {(state === "bad" || state === "failed") && <p role="alert" className="text-xs text-grain-200">{t(state === "bad" ? "footer.newsletter.bad" : "footer.newsletter.failed")}</p>}
    </form>
  );
}
