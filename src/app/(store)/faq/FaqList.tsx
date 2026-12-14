"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/i18n/client";

type Item = { id: string; question: string; text: string; answer: ReactNode };
type Group = { category: string; label: string; items: Item[] };

/** Topic links, a search box that filters as you type, and the questions as open/close panels. */
export function FaqList({ groups }: { groups: Group[] }) {
  const t = useT();
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups
    .map((g) => ({ ...g, items: words.length ? g.items.filter((i) => words.every((w) => `${i.question} ${i.text}`.toLowerCase().includes(w))) : g.items }))
    .filter((g) => g.items.length);
  const count = shown.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <div role="search" className="mx-auto flex w-full max-w-xl">
          <label htmlFor="faq-q" className="sr-only">{t("faq.searchLabel")}</label>
          <input id="faq-q" type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, 80))} placeholder={t("faq.searchPh")} className="input w-full" autoComplete="off" />
        </div>
        {words.length > 0 && (
          <p role="status" className="text-center text-sm text-ink-soft">{count ? t("faq.matches", { count }) : t("faq.noMatch", { q })}</p>
        )}
        {!words.length && groups.length > 1 && (
          <nav aria-label={t("faq.topics")} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:flex-wrap sm:justify-center">
            {groups.map((g) => (
              <a key={g.category} href={`#faq-${g.category}`} className="whitespace-nowrap rounded-full border-2 border-line bg-white px-4 py-1.5 text-sm font-bold transition hover:-translate-y-0.5 hover:border-leaf-200">{g.label}</a>
            ))}
          </nav>
        )}
      </div>

      {shown.map((g) => (
        <section key={g.category} id={`faq-${g.category}`} aria-labelledby={`faq-h-${g.category}`} className="mx-auto grid w-full max-w-3xl scroll-mt-28 gap-3">
          <h2 id={`faq-h-${g.category}`} className="text-2xl">{g.label}</h2>
          <div className="grid gap-2">
            {g.items.map((i) => (
              <details key={i.id} className="group rounded-2xl border-2 border-line bg-white open:border-leaf-200 open:shadow-sm" open={words.length > 0 && count <= 3}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-bold [&::-webkit-details-marker]:hidden">
                  <span>{i.question}</span>
                  <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-leaf-50 text-leaf-700 transition group-open:rotate-45">+</span>
                </summary>
                <div className="grid gap-3 px-5 pb-5 leading-relaxed text-ink-soft">{i.answer}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
