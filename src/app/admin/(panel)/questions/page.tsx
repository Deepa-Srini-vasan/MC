import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/db";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { Icon } from "../icons";
import { answerQuestion, setQuestionStatus, deleteQuestion } from "../../questionActions";

export const metadata = { title: "Product questions" };

const TABS = [
  { key: "PENDING", label: "Waiting", icon: "clock", tone: "bg-[#fff1c9] text-grain-700" },
  { key: "PUBLISHED", label: "Published", icon: "check", tone: "bg-[#d9f7ec] text-leaf-800" },
  { key: "REJECTED", label: "Rejected", icon: "x", tone: "bg-[#ffe3e3] text-red-800" },
] as const;

type SP = Promise<{ status?: string; q?: string }>;

export default async function Questions({ searchParams }: { searchParams: SP }) {
  await pageGuard("reviews");
  const sp = await searchParams;
  const status = TABS.some((t) => t.key === sp.status) || sp.status === "ALL" ? sp.status! : "PENDING";
  const q = (sp.q ?? "").trim().slice(0, 80);
  const where: Prisma.ProductQuestionWhereInput = {
    ...(status !== "ALL" ? { status } : {}),
    ...(q ? { OR: [{ question: ci(q) }, { answer: ci(q) }, { product: { name: ci(q) } }] } : {}),
  };
  const [rows, counts] = await Promise.all([
    db.productQuestion.findMany({
      where,
      orderBy: status === "PENDING" ? { createdAt: "asc" } : { createdAt: "desc" },
      take: 200,
      include: { product: { select: { id: true, name: true, slug: true } } },
    }),
    db.productQuestion.groupBy({ by: ["status"], _count: true }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const askers = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter((x): x is string => !!x) } }, select: { id: true, name: true, phone: true, blocked: true } });
  const askerOf = (id: string | null) => askers.find((a) => a.id === id);
  const tabHref = (s: string) => `/admin/questions?status=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <h1 className="text-2xl font-bold">Product questions</h1>
        <p className="text-sm text-ink-soft">Customers ask on product pages. Answer and publish to show it there; the customer gets a WhatsApp message with a link the first time.</p>
      </div>

      <nav aria-label="Question status" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {TABS.map((t) => (
          <Link key={t.key} href={tabHref(t.key)} aria-current={status === t.key ? "page" : undefined}
            className={`card flex items-center gap-3 p-4 transition hover:-translate-y-0.5 ${status === t.key ? "ring-2 ring-leaf-500" : ""}`}>
            <span className={`clay h-10 w-10 ${t.tone}`}><Icon name={t.icon} /></span>
            <span><span className="tnum block text-xl font-extrabold">{count(t.key)}</span><span className="text-xs text-ink-soft">{t.label}</span></span>
          </Link>
        ))}
        <Link href={tabHref("ALL")} aria-current={status === "ALL" ? "page" : undefined}
          className={`card flex items-center gap-3 p-4 transition hover:-translate-y-0.5 ${status === "ALL" ? "ring-2 ring-leaf-500" : ""}`}>
          <span className="clay h-10 w-10 bg-[#efe8ff] text-[#4b3a8a]"><Icon name="help" /></span>
          <span><span className="tnum block text-xl font-extrabold">{counts.reduce((s, c) => s + c._count, 0)}</span><span className="text-xs text-ink-soft">All</span></span>
        </Link>
      </nav>

      <form method="get" className="card flex flex-wrap items-end gap-3 p-4" role="search" aria-label="Search questions">
        <input type="hidden" name="status" value={status} />
        <div className="min-w-[200px] flex-1"><label className="label" htmlFor="qq">Search question, answer or product</label><input id="qq" name="q" type="search" defaultValue={q} className="input" /></div>
        <button className="btn-ghost">Search</button>
      </form>

      <ul className="grid gap-3">
        {rows.length === 0 && (
          <li className="card p-6 text-sm text-ink-soft">{status === "PENDING" && !q ? "All caught up: no questions are waiting for an answer." : "No questions here."}</li>
        )}
        {rows.map((r) => {
          const asker = askerOf(r.userId);
          const tab = TABS.find((t) => t.key === r.status);
          return (
            <li key={r.id} className={`card grid gap-3 p-4 ${r.status === "PENDING" ? "border-l-4 border-l-grain-500" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/products/${r.product.id}`} className="font-bold hover:text-leaf-700">{r.product.name}</Link>
                  <Link href={`/p/${r.product.slug}#questions`} target="_blank" className="text-xs text-leaf-700 underline">view on store<span className="sr-only"> (opens in a new tab)</span></Link>
                  {tab && <span className={`pill ${tab.tone}`}>{tab.label}</span>}
                </span>
                <span className="text-xs text-ink-faint">
                  {asker ? <Link href={`/admin/customers/${asker.id}`} className="underline">{asker.name || r.askerName || "Customer"} · {asker.phone}</Link> : r.askerName || "Guest"}
                  {asker?.blocked && <span className="ml-1 font-bold text-red-700">(blocked)</span>} · {r.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
                </span>
              </div>

              <ActionForm action={answerQuestion} className="grid gap-2">
                <input type="hidden" name="id" value={r.id} />
                <label className="label mb-0" htmlFor={`q-${r.id}`}>Question <span className="font-normal text-ink-faint">(you can fix typos)</span></label>
                <input id={`q-${r.id}`} name="question" defaultValue={r.question} maxLength={300} className="input font-semibold" />
                <label className="label mb-0" htmlFor={`a-${r.id}`}>Answer</label>
                <textarea id={`a-${r.id}`} name="answer" defaultValue={r.answer ?? ""} rows={3} maxLength={2000} className="input" placeholder="Write a friendly, clear answer…" />
                {r.answeredAt && <p className="text-xs text-ink-faint">Answered by {r.answeredBy ?? "staff"} on {r.answeredAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}{r.helpful ? ` · ${r.helpful} found it helpful` : ""}</p>}
                <div className="flex flex-wrap gap-2">
                  {r.status === "PUBLISHED" ? (
                    <button name="publish" value="1" className="btn-primary py-1.5">Save answer</button>
                  ) : (
                    <>
                      <button name="publish" value="1" className="btn-primary py-1.5">Answer & publish</button>
                      <button name="publish" value="0" className="btn-ghost py-1.5">Save without publishing</button>
                    </>
                  )}
                </div>
              </ActionForm>

              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {r.status !== "REJECTED" && (
                  <ActionForm action={setQuestionStatus} className="grid gap-1">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="REJECTED" />
                    <button className="btn-ghost py-1.5">{r.status === "PUBLISHED" ? "Hide (reject)" : "Reject"}</button>
                  </ActionForm>
                )}
                {r.status !== "PENDING" && (
                  <ActionForm action={setQuestionStatus} className="grid gap-1">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="PENDING" />
                    <button className="btn-ghost py-1.5">Move back to waiting</button>
                  </ActionForm>
                )}
                <ActionForm action={deleteQuestion} confirm="Delete this question? This can't be undone." className="grid gap-1">
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn-ghost py-1.5 text-red-700">Delete</button>
                </ActionForm>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
