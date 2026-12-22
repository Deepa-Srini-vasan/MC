import Link from "next/link";
import { db } from "@/lib/core/db";
import { pageGuard } from "../guard";
import { FAQ_CATEGORIES, FAQ_CATEGORY_LABEL, type FaqCategory } from "@/lib/content/faqRules";
import { addStarterFaqs, deleteFaq, moveFaq, publishAllFaqs, togglePublishFaq } from "../../faqActions";
import { FaqForm } from "./FaqForm";

export const metadata = { title: "Store FAQ" };

export default async function AdminFaq() {
  await pageGuard("settings");
  const rows = await db.faqItem.findMany({ orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });
  const hidden = rows.filter((r) => !r.published).length;
  const groups = FAQ_CATEGORIES.map((c) => ({ c, items: rows.filter((r) => r.category === c) })).filter((g) => g.items.length);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Store FAQ</h1>
          <p className="text-sm text-ink-soft">Questions and answers on the <Link href="/faq" target="_blank" className="underline">FAQ page</Link> (linked in the footer). {rows.length} question{rows.length === 1 ? "" : "s"}{hidden ? `, ${hidden} hidden` : ""}.</p>
        </div>
        {hidden > 0 && (
          <form action={publishAllFaqs}><button className="btn-ghost">Publish all {hidden} hidden</button></form>
        )}
      </div>

      {rows.length === 0 && (
        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">Start with common questions</h2>
          <p className="text-sm text-ink-soft">Adds 14 questions about ordering, delivery, payments, returns, products, points and bulk orders, using your current delivery and COD settings. They&apos;re added <b>hidden</b>: read and adjust them, then publish.</p>
          <form action={addStarterFaqs}><button className="btn-primary">Add starter questions</button></form>
        </section>
      )}

      <details className="card p-5" open={rows.length === 0}>
        <summary className="cursor-pointer font-bold">Add a question</summary>
        <div className="mt-4"><FaqForm /></div>
      </details>

      {groups.map(({ c, items }) => (
        <section key={c} className="grid gap-2" aria-labelledby={`fqh-${c}`}>
          <h2 id={`fqh-${c}`} className="text-lg font-bold">{FAQ_CATEGORY_LABEL[c as FaqCategory]}</h2>
          <ul className="card divide-y divide-line">
            {items.map((r, i) => (
              <li key={r.id} className="p-4">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                    <span className="flex-1 font-bold">{r.question}</span>
                    {!r.published && <span className="pill bg-line text-ink-soft">Hidden</span>}
                    {(r.questionTa || r.questionHi) && <span className="pill bg-leaf-100 text-leaf-800">{[r.questionTa && "த", r.questionHi && "हि"].filter(Boolean).join(" ")}</span>}
                    <span className="text-xs text-ink-soft underline">Edit</span>
                  </summary>
                  <div className="mt-4">
                    <FaqForm initial={{ id: r.id, category: r.category as FaqCategory, question: r.question, answer: r.answer, questionTa: r.questionTa ?? "", answerTa: r.answerTa ?? "", questionHi: r.questionHi ?? "", answerHi: r.answerHi ?? "", published: r.published }} />
                  </div>
                </details>
                <div className="mt-2 flex flex-wrap gap-2 text-sm">
                  <form action={moveFaq}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="dir" value="up" /><button className="btn-ghost px-3 py-1 disabled:opacity-40" disabled={i === 0} aria-label={`Move up: ${r.question}`}>↑</button></form>
                  <form action={moveFaq}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="dir" value="down" /><button className="btn-ghost px-3 py-1 disabled:opacity-40" disabled={i === items.length - 1} aria-label={`Move down: ${r.question}`}>↓</button></form>
                  <form action={togglePublishFaq}><input type="hidden" name="id" value={r.id} /><button className="btn-ghost px-3 py-1">{r.published ? "Hide" : "Publish"}</button></form>
                  <details className="relative">
                    <summary className="btn-ghost cursor-pointer list-none px-3 py-1 text-red-700" aria-label={`Delete: ${r.question}`}>Delete</summary>
                    <form action={deleteFaq} className="mt-2 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2">
                      <input type="hidden" name="id" value={r.id} />
                      <span className="text-xs text-red-800">Delete for good?</span>
                      <button className="rounded-full bg-red-700 px-3 py-1 text-xs font-bold text-white">Yes, delete</button>
                    </form>
                  </details>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
