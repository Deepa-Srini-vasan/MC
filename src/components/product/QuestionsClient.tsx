"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/i18n/apiError";
import { formatDate } from "@/i18n/format";

export type PublicQA = { id: string; askerName: string; question: string; answer: string; date: string; helpful: number };

const VOTES_KEY = "nfz_qa_helpful_v1";
const SHOW = 5;

function readVotes(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(VOTES_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-300) : [];
  } catch {
    return [];
  }
}

export function QuestionsClient({ productId, slug, items, viewer }: { productId: string; slug: string; items: PublicQA[]; viewer: "guest" | "customer" | "staff" }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const [voted, setVoted] = useState<string[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => setVoted(readVotes()), []);

  async function vote(id: string) {
    if (voted.includes(id)) return;
    const next = [...voted, id];
    setVoted(next);
    try { localStorage.setItem(VOTES_KEY, JSON.stringify(next.slice(-300))); } catch {}
    const r = await fetch("/api/questions/helpful", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j?.counted) setCounts((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 }));
  }

  const shown = all ? items : items.slice(0, SHOW);
  return (
    <div className="grid gap-5">
      {items.length > 0 && (
        <ul className="grid gap-3">
          {shown.map((q) => {
            const n = q.helpful + (counts[q.id] ?? 0);
            const mine = voted.includes(q.id);
            return (
              <li key={q.id} className="card grid gap-3 p-5">
                <div className="flex gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-100 font-display font-bold text-[#2a5d8f]" aria-hidden>Q</span>
                  <div className="grid gap-0.5">
                    <p className="font-bold"><span className="sr-only">{t("product.qa.questionSr")} </span>{q.question}</p>
                    <p className="text-xs text-ink-faint">{t("product.qa.askedBy", { name: q.askerName })}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-mint-100 font-display font-bold text-leaf-800" aria-hidden>A</span>
                  <div className="grid gap-1">
                    <p className="whitespace-pre-line text-ink-soft"><span className="sr-only">{t("product.qa.answerSr")} </span>{q.answer}</p>
                    <p className="text-xs text-ink-faint">{t("product.qa.team", { date: formatDate(q.date, t.locale) })}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-11 text-xs text-ink-soft">
                  <span>{t("product.qa.helpful")}</span>
                  <button
                    type="button"
                    onClick={() => vote(q.id)}
                    disabled={mine}
                    aria-pressed={mine}
                    className={`rounded-full border-2 px-3 py-1 font-bold transition ${mine ? "border-leaf-200 bg-leaf-50 text-leaf-800" : "border-line bg-white hover:border-leaf-500"}`}
                  >
                    👍 {mine ? t("product.qa.thanks") : t("common.yes")}
                  </button>
                  {n > 0 && <span aria-live="polite">{t("product.qa.foundHelpful", { count: n })}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > SHOW && (
        <button type="button" onClick={() => setAll((x) => !x)} className="btn-ghost w-max" aria-expanded={all}>
          {all ? t("product.qa.showFewer") : t("product.qa.showAll", { count: items.length })}
        </button>
      )}
      <AskForm productId={productId} slug={slug} viewer={viewer} />
    </div>
  );
}

function AskForm({ productId, slug, viewer }: { productId: string; slug: string; viewer: "guest" | "customer" | "staff" }) {
  const t = useT();
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | { error: string }>("idle");

  if (viewer === "guest") {
    return (
      <p className="rounded-2xl bg-grain-50 p-4 text-sm">
        {t("product.qa.guestAsk")}{" "}
        <Link href={`/login?next=${encodeURIComponent(`/p/${slug}#questions`)}`} className="font-bold text-leaf-700 underline">{t("product.qa.guestLink")}</Link>
      </p>
    );
  }
  if (viewer === "staff") return <p className="text-sm text-ink-faint">{t("product.qa.staffNote")}</p>;
  if (state === "done") {
    return (
      <p role="status" className="rounded-2xl bg-leaf-50 p-4 text-sm font-semibold text-leaf-800">
        {t("product.qa.done")}
      </p>
    );
  }

  const len = text.trim().length;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (len < 10 || len > 300) return setState({ error: t("product.qa.tooShort") });
    setState("sending");
    const r = await fetch("/api/questions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId, question: text }) }).catch(() => null);
    if (!r) return setState({ error: t("common.networkError") });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setState("done");
    else setState({ error: apiErrorText(t, j, t("product.qa.sendFailed")) });
  }

  return (
    <form onSubmit={submit} className="card grid gap-3 p-5" aria-labelledby="ask-h">
      <h3 id="ask-h" className="text-lg font-bold">{t("product.qa.askTitle")}</h3>
      <label htmlFor="qa-text" className="sr-only">{t("product.qa.yourQuestion")}</label>
      <textarea
        id="qa-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={300}
        rows={3}
        required
        className="input"
        placeholder={t("product.qa.placeholder")}
        aria-describedby="qa-help"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="qa-help" className="text-xs text-ink-faint">{t("product.qa.help", { len })}</p>
        <button className="btn-primary" disabled={state === "sending" || len < 10}>{state === "sending" ? t("product.qa.sending") : t("product.qa.send")}</button>
      </div>
      {typeof state === "object" && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
