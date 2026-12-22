"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useT } from "@/i18n/client";
import { HTML_LANG } from "@/i18n/config";
import { CHAT_LIMITS, isOnline, matchFaqs, type ChatMessageView } from "@/lib/messaging/chatRules";

type Thread = { status: "OPEN" | "CLOSED"; hasPhone: boolean; messages: ChatMessageView[] };
type Faq = { id: string; question: string; answer: string };

/** This device's chat state: when the visitor last wrote (so we look for replies) and the last reply they've seen. */
const STORE_KEY = "mc_chat_v1";
const ACTIVE_FOR_MS = 3 * 86_400_000;
type Stored = { active?: number; seen?: string };
const readStore = (): Stored => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}") as Stored; } catch { return {}; } };
const writeStore = (v: Stored) => { try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...readStore(), ...v })); } catch { /* private mode */ } };

const HIDDEN_ON = /^\/(?:(?:ta|hi|te|ml|kn)\/)?(?:pay|partner)(?:\/|$)/;
const ERROR_KEY: Record<string, string> = {
  chat_phone_required: "chat.errPhone", chat_phone_invalid: "chat.errPhoneInvalid", chat_too_many: "chat.errTooMany", chat_full: "chat.errFull", chat_off: "chat.errOff",
};

export function ChatPanel({ openHour, closeHour, whatsappHref }: { openHour: number; closeHour: number; whatsappHref: string | null }) {
  const t = useT();
  const locale = useLocale();
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [online, setOnline] = useState(() => isOnline(new Date(), openHour, closeHour));
  const [me, setMe] = useState<{ name: string | null } | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [unread, setUnread] = useState(false);
  const [faqs, setFaqs] = useState<Faq[] | null>(null);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const launcher = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const lastAt = useRef<string | null>(null);

  const timeLabel = useCallback((h: number) => {
    const d = new Date(Date.UTC(2026, 0, 1, (h % 24) - 5, 30)); // h:00 in India
    return new Intl.DateTimeFormat(HTML_LANG[locale], { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(d);
  }, [locale]);

  const merge = useCallback((incoming: ChatMessageView[], replace: boolean) => {
    setThread((cur) => {
      const base = replace || !cur ? [] : cur.messages;
      const seen = new Set(base.map((m) => m.id));
      const messages = [...base, ...incoming.filter((m) => !seen.has(m.id))];
      return { status: cur?.status ?? "OPEN", hasPhone: cur?.hasPhone ?? false, messages };
    });
    const last = incoming[incoming.length - 1];
    if (last && (!lastAt.current || last.at > lastAt.current)) lastAt.current = last.at;
  }, []);

  /** Full load (first open) or just the messages after the last one we have. */
  const refresh = useCallback(async (full: boolean) => {
    const q = !full && lastAt.current ? `?after=${encodeURIComponent(lastAt.current)}` : "";
    const res = await fetch(`/api/chat${q}`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return null;
    const d = (await res.json()) as { online: boolean; thread: Thread | null; me?: { name: string | null } | null };
    setOnline(d.online);
    if (d.me !== undefined) setMe(d.me);
    if (!d.thread) { if (full) setThread(null); return d; }
    const th = d.thread;
    merge(th.messages, full);
    setThread((cur) => (cur ? { ...cur, status: th.status, hasPhone: th.hasPhone } : cur));
    return d;
  }, [merge]);

  // Open from a link (?chat=open), e.g. in a WhatsApp message.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("chat") === "open") setOpen(true);
  }, []);

  // First open: load the chat and the FAQ answers.
  useEffect(() => {
    if (!open || loaded) return;
    setLoaded(true);
    void refresh(true);
  }, [open, loaded, refresh]);
  useEffect(() => {
    if (!open || faqs) return;
    setFaqs([]);
    void fetch(`/api/chat/faq?locale=${locale}`).then((r) => (r.ok ? r.json() : { items: [] })).then((d: { items: Faq[] }) => setFaqs(d.items)).catch(() => {});
  }, [open, faqs, locale]);

  // Look for replies: every few seconds while open, once a minute while closed if they chatted recently.
  useEffect(() => {
    const active = (readStore().active ?? 0) > Date.now() - ACTIVE_FOR_MS;
    if (!open && !active) return;
    if (!open && !lastAt.current && !loaded) {
      // Closed, never opened on this page: one quiet full load so we know where the chat stands.
      setLoaded(true);
      void refresh(true);
    }
    const id = window.setInterval(() => { if (!document.hidden) void refresh(false); }, open ? CHAT_LIMITS.pollOpenMs : CHAT_LIMITS.pollClosedMs);
    return () => window.clearInterval(id);
  }, [open, loaded, refresh]);

  // Unread dot: a reply newer than the last one seen with the panel open.
  useEffect(() => {
    const lastStaff = [...(thread?.messages ?? [])].reverse().find((m) => m.from === "STAFF");
    if (!lastStaff) return setUnread(false);
    if (open) { writeStore({ seen: lastStaff.at }); setUnread(false); }
    else setUnread(lastStaff.at > (readStore().seen ?? ""));
  }, [thread, open]);

  // Keep the newest message in view.
  useEffect(() => { if (open) logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [thread?.messages.length, notice, open]);

  useEffect(() => { if (open) box.current?.focus(); }, [open]);

  const close = () => { setOpen(false); launcher.current?.focus(); };

  const suggestions = useMemo(() => (faqs && text.trim().length >= 3 ? matchFaqs(text, faqs) : []), [faqs, text]);
  const guest = me === null;
  const isNewChat = !thread || thread.status === "CLOSED" || thread.messages.length === 0;
  const askPhone = guest && (isNewChat || !thread?.hasPhone);
  const phoneRequired = askPhone && !online;

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, name: askPhone && isNewChat ? name : undefined, phone: askPhone ? phone : undefined, page: path, locale, website: (document.getElementById("chat-website") as HTMLInputElement | null)?.value || undefined }),
    }).catch(() => null);
    setSending(false);
    const d = (await res?.json().catch(() => null)) as { ok?: boolean; message?: ChatMessageView; isNew?: boolean; code?: string } | null;
    if (!res?.ok || !d?.ok) {
      setError(t.dyn(ERROR_KEY[d?.code ?? ""] ?? "chat.error"));
      return;
    }
    setText("");
    writeStore({ active: Date.now() });
    if (d.message) {
      if (d.isNew) { lastAt.current = null; setThread({ status: "OPEN", hasPhone: !!phone || !guest, messages: [] }); }
      merge([d.message], false);
      if (phone) setThread((cur) => (cur ? { ...cur, hasPhone: true } : cur));
      if (d.isNew) setNotice(online ? t("chat.sentOnline") : t("chat.sentAway", { time: timeLabel(openHour) }));
    }
    box.current?.focus();
  }

  if (HIDDEN_ON.test(path)) return null;
  const msgTime = (iso: string) => new Intl.DateTimeFormat(HTML_LANG[locale], { hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  return (
    <div className="print:hidden">
      {!open && (
        <button
          ref={launcher}
          type="button"
          onClick={() => setOpen(true)}
          aria-label={unread ? t("chat.openUnread") : t("chat.open")}
          aria-haspopup="dialog"
          className="chat-launcher fixed bottom-4 right-4 z-40 grid h-14 w-14 place-items-center rounded-full bg-leaf-700 text-white shadow-[0_6px_0_rgb(var(--leaf-900)/.9),0_14px_30px_-10px_rgba(43,35,80,.55)] transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-grain-500 sm:bottom-6 sm:right-6"
        >
          <span aria-hidden className="art art-chat h-14 w-14" />
          <svg viewBox="0 0 24 24" className="art-off-chat h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12Z" />
            <path d="M8.5 11h.01M12 11h.01M15.5 11h.01" strokeWidth="3" />
          </svg>
          {unread && <span className="absolute right-0.5 top-0.5 h-4 w-4 rounded-full border-2 border-white bg-[#f2588f]" aria-hidden />}
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby="chat-h"
          onKeyDown={(e) => { if (e.key === "Escape") close(); }}
          className="fixed inset-x-2 bottom-2 z-50 flex max-h-[min(640px,calc(100dvh-1rem))] flex-col overflow-hidden rounded-3xl border-2 border-leaf-700 bg-white text-ink shadow-[0_20px_50px_-15px_rgba(43,35,80,.6)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[380px]"
        >
          <header className="flex items-start gap-3 bg-leaf-700 px-4 py-3 text-white">
            <div className="min-w-0 flex-1">
              <h2 id="chat-h" className="font-display text-lg font-bold leading-tight">{t("chat.title")}</h2>
              <p className="flex items-center gap-1.5 text-xs text-leaf-100">
                <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${online ? "bg-[#5fd6ad]" : "bg-grain-300"}`} aria-hidden />
                {online ? t("chat.online") : t("chat.away", { time: timeLabel(openHour) })}
              </p>
            </div>
            <button type="button" onClick={close} aria-label={t("chat.close")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-xl font-bold hover:bg-white/25">×</button>
          </header>

          <div ref={logRef} role="log" aria-live="polite" aria-label={t("chat.title")} className="grid min-h-[140px] flex-1 content-start gap-2 overflow-y-auto bg-paper px-3 py-3 text-sm">
            <p className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 shadow-sm">
              {online || !guest ? t("chat.hello", { name: me?.name ? ` ${me.name}` : "" }) : t("chat.awayHello", { time: timeLabel(openHour) })}
            </p>
            {isNewChat && (
              <div className="flex flex-wrap gap-1.5">
                <Link href="/track" className="rounded-full border border-leaf-700 bg-white px-3 py-1 text-xs font-bold text-leaf-800 hover:bg-leaf-50">{t("chat.quickTrack")}</Link>
                <Link href="/faq" className="rounded-full border border-leaf-700 bg-white px-3 py-1 text-xs font-bold text-leaf-800 hover:bg-leaf-50">{t("chat.quickFaq")}</Link>
                {whatsappHref && (
                  <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="rounded-full border border-leaf-700 bg-white px-3 py-1 text-xs font-bold text-leaf-800 hover:bg-leaf-50">
                    {t("chat.quickWhatsapp")}<span className="sr-only"> {t("header.newTab")}</span>
                  </a>
                )}
              </div>
            )}
            {thread?.messages.map((m) => (
              <div key={m.id} className={`grid max-w-[85%] gap-0.5 ${m.from === "CUSTOMER" ? "justify-self-end text-right" : ""}`}>
                <p className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left ${m.from === "CUSTOMER" ? "rounded-br-sm bg-leaf-700 text-white" : "rounded-bl-sm bg-white shadow-sm"}`}>
                  <span className="sr-only">{m.from === "CUSTOMER" ? t("chat.you") : m.staffName ?? t("chat.us")}: </span>{m.body}
                </p>
                <span className="px-1 text-[11px] text-ink-soft">{m.from === "STAFF" ? `${m.staffName ?? t("chat.us")} · ` : ""}{msgTime(m.at)}</span>
              </div>
            ))}
            {notice && <p role="status" className="max-w-[85%] rounded-2xl rounded-bl-sm bg-grain-50 px-3 py-2 text-ink">{notice}</p>}
            {thread?.status === "CLOSED" && thread.messages.length > 0 && (
              <div className="grid justify-items-center gap-1 py-1 text-xs text-ink-soft">
                <p>{t("chat.closed")}</p>
                <button type="button" onClick={() => { setThread(null); lastAt.current = null; setNotice(""); box.current?.focus(); }} className="font-bold text-leaf-800 underline">{t("chat.newChat")}</button>
              </div>
            )}
          </div>

          {suggestions.length > 0 && (
            <div className="max-h-40 overflow-y-auto border-t border-line bg-grain-50 px-3 py-2 text-sm">
              <p className="text-xs font-bold uppercase tracking-wide text-grain-700">{t("chat.mightHelp")}</p>
              {suggestions.map((f) => (
                <details key={f.id} className="py-1">
                  <summary className="cursor-pointer font-semibold">{f.question}</summary>
                  <p className="mt-1 whitespace-pre-line text-ink-soft">{f.answer}</p>
                </details>
              ))}
            </div>
          )}

          <form onSubmit={send} className="grid gap-2 border-t border-line p-3">
            {askPhone && (
              <div className="grid grid-cols-2 gap-2">
                {isNewChat && (
                  <div>
                    <label htmlFor="chat-name" className="sr-only">{t("chat.nameLabel")}</label>
                    <input id="chat-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={CHAT_LIMITS.nameMax} placeholder={t("chat.nameLabel")} autoComplete="given-name" className="input py-2" />
                  </div>
                )}
                <div className={isNewChat ? "" : "col-span-2"}>
                  <label htmlFor="chat-phone" className="sr-only">{phoneRequired ? t("chat.phoneLabel") : t("chat.phoneOptional")}</label>
                  <input id="chat-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" autoComplete="tel-national" maxLength={14} required={phoneRequired} placeholder={phoneRequired ? t("chat.phoneLabel") : t("chat.phoneOptional")} aria-describedby="chat-phone-hint" className="input py-2" />
                </div>
                <p id="chat-phone-hint" className="col-span-2 -mt-1 text-[11px] text-ink-soft">{t("chat.phoneHint")}</p>
              </div>
            )}
            {/* Spam trap: hidden from people, bots fill it in. */}
            <input id="chat-website" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
            <div className="flex items-end gap-2">
              <label htmlFor="chat-msg" className="sr-only">{t("chat.messageLabel")}</label>
              <textarea
                id="chat-msg"
                ref={box}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                rows={2}
                maxLength={CHAT_LIMITS.bodyMax}
                placeholder={t("chat.messagePh")}
                className="input min-h-[44px] flex-1 resize-none py-2"
              />
              <button className="btn-primary shrink-0 px-4 py-2.5 text-sm disabled:opacity-50" disabled={sending || !text.trim()}>{sending ? t("chat.sending") : t("chat.send")}</button>
            </div>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
            <p className="text-[11px] text-ink-soft">
              <Link href="/policies/privacy" className="underline">{t("chat.privacy")}</Link>
            </p>
          </form>
        </section>
      )}
    </div>
  );
}
