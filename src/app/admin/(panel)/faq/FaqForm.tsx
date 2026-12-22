"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { renderMarkdown } from "@/lib/core/markdown";
import { FAQ_CATEGORIES, FAQ_CATEGORY_LABEL, FAQ_LIMITS, type FaqCategory } from "@/lib/content/faqRules";
import { saveFaq } from "../../faqActions";

export type FaqFormValues = {
  id?: string; category: FaqCategory; question: string; answer: string;
  questionTa: string; answerTa: string; questionHi: string; answerHi: string; published: boolean;
};

const EMPTY: FaqFormValues = { category: "ordering", question: "", answer: "", questionTa: "", answerTa: "", questionHi: "", answerHi: "", published: true };

/** Add or edit one question. The English answer has a live preview (same formatting as the /faq page). */
export function FaqForm({ initial }: { initial?: FaqFormValues }) {
  const [state, onSubmit, pending] = useServerForm(saveFaq);
  const v = initial ?? EMPTY;
  const [answer, setAnswer] = useState(v.answer);
  const p = v.id ?? "new";
  return (
    // A new-question form clears after each successful add.
    <form key={initial ? p : String(state?.ok && state.at)} onSubmit={onSubmit} className="grid gap-3">
      {v.id && <input type="hidden" name="id" value={v.id} />}
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <div>
          <label htmlFor={`fq-cat-${p}`} className="label">Topic</label>
          <select id={`fq-cat-${p}`} name="category" defaultValue={v.category} className="input">
            {FAQ_CATEGORIES.map((c) => <option key={c} value={c}>{FAQ_CATEGORY_LABEL[c]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`fq-q-${p}`} className="label">Question</label>
          <input id={`fq-q-${p}`} name="question" defaultValue={v.question} maxLength={FAQ_LIMITS.question} required className="input" />
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <label htmlFor={`fq-a-${p}`} className="label">Answer</label>
          <textarea id={`fq-a-${p}`} name="answer" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={FAQ_LIMITS.answer} required rows={5} className="input text-sm leading-relaxed" aria-describedby={`fq-a-help-${p}`} />
          <p id={`fq-a-help-${p}`} className="mt-1 text-xs text-ink-soft">**bold**, [link text](/page or https://…), lines starting with - for a list.</p>
        </div>
        <div className="grid content-start gap-1">
          <p className="label">How it looks</p>
          <div className="grid gap-2 rounded-xl border border-line bg-white p-3 text-sm leading-relaxed text-ink-soft">{answer.trim() ? renderMarkdown(answer) : <span className="text-ink-faint">The answer appears here.</span>}</div>
        </div>
      </div>
      <details className="rounded-xl border border-line bg-white/60 p-3">
        <summary className="cursor-pointer text-sm font-bold">Tamil and Hindi (optional){(v.questionTa || v.questionHi) ? <span className="ml-2 font-normal text-ink-soft">{[v.questionTa && "Tamil", v.questionHi && "Hindi"].filter(Boolean).join(" + ")} added</span> : null}</summary>
        <p className="mt-2 text-xs text-ink-soft">Left empty, shoppers using Tamil or Hindi see the English text. Fill both the question and the answer.</p>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {([["Ta", "Tamil"], ["Hi", "Hindi"]] as const).map(([k, name]) => (
            <div key={k} className="grid gap-2">
              <label htmlFor={`fq-q${k}-${p}`} className="label">{name} question</label>
              <input id={`fq-q${k}-${p}`} name={`question${k}`} defaultValue={v[`question${k}`]} maxLength={FAQ_LIMITS.question} className="input" lang={k.toLowerCase()} />
              <label htmlFor={`fq-a${k}-${p}`} className="label">{name} answer</label>
              <textarea id={`fq-a${k}-${p}`} name={`answer${k}`} defaultValue={v[`answer${k}`]} maxLength={FAQ_LIMITS.answer} rows={4} className="input text-sm" lang={k.toLowerCase()} />
            </div>
          ))}
        </div>
      </details>
      {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" name="published" defaultChecked={v.published} className="h-5 w-5" /> Show on the FAQ page
        </label>
        <button className="btn-primary disabled:opacity-50" disabled={pending}>{pending ? "Saving…" : v.id ? "Save" : "Add question"}</button>
      </div>
    </form>
  );
}
