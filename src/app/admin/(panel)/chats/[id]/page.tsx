import Link from "next/link";
import { WA_CHAT_PAGE } from "@/lib/waBotRules";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canSend } from "@/lib/campaigns";
import { waHref } from "@/lib/storeContent";
import { pageGuard } from "../../guard";
import { deleteChat, setChatStatus } from "../../../chatActions";
import { AutoRefresh } from "../AutoRefresh";
import { ReplyForm } from "./ReplyForm";

export const metadata = { title: "Chat" };

const LANG: Record<string, string> = { en: "English", ta: "Tamil", hi: "Hindi" };
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default async function ChatThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("customers");
  const { id } = await params;
  const t = await db.chatThread.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" } } } });
  if (!t) notFound();
  await db.chatThread.update({ where: { id }, data: { staffSeenAt: new Date() } });
  const customer = t.userId ? await db.user.findUnique({ where: { id: t.userId }, select: { id: true, name: true, phone: true, deletedAt: true } }) : null;
  const visitorHere = !!t.customerSeenAt && Date.now() - +t.customerSeenAt < 2 * 60_000;
  const wa = t.phone ? waHref(t.phone) : "";

  return (
    <div className="grid max-w-3xl gap-5">
      <AutoRefresh everyMs={5_000} />
      <div>
        <Link href="/admin/chats" className="text-sm text-ink-soft hover:underline">← Store chat</Link>
        <h1 className="text-2xl font-bold">
          {t.name ?? "Visitor"}
          {t.status === "CLOSED" && <span className="pill ml-2 bg-line align-middle text-sm text-ink-soft">Closed</span>}
        </h1>
        <p className="text-sm text-ink-soft">
          Started {when(t.createdAt)}{t.page ? <> on <span className="font-mono">{t.page}</span></> : null} · {LANG[t.locale] ?? t.locale}
          {" · "}{t.page === WA_CHAT_PAGE ? <b className="text-leaf-800">On WhatsApp: your replies go to their WhatsApp</b> : visitorHere ? <b className="text-leaf-800">On the store now</b> : "Not on the store now"}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {t.phone && <span>Mobile <b className="tnum">{t.phone}</b></span>}
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">Continue on WhatsApp<span className="sr-only"> (opens in a new tab)</span></a>}
          {customer && !customer.deletedAt && <Link href={`/admin/customers/${customer.id}`} className="underline">Customer: {customer.name ?? customer.phone}</Link>}
        </p>
      </div>

      <section aria-label="Messages" className="card grid gap-3 bg-paper p-4">
        {t.messages.map((m) => (
          <div key={m.id} className={`grid max-w-[85%] gap-0.5 ${m.from === "STAFF" ? "justify-self-end text-right" : ""}`}>
            <p className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm ${m.from === "STAFF" ? "rounded-br-sm bg-leaf-700 text-white" : "rounded-bl-sm bg-white shadow-sm"}`}>{m.body}</p>
            <span className="px-1 text-xs text-ink-soft">{m.from === "STAFF" ? `${m.staffName ?? "Staff"} · ` : `${t.name ?? "Visitor"} · `}{when(m.createdAt)}</span>
          </div>
        ))}
      </section>

      <section className="card grid gap-3 p-5" aria-labelledby="reply-h">
        <h2 id="reply-h" className="font-bold">Reply</h2>
        {!visitorHere && <p className="text-xs text-ink-soft">{t.phone ? "They've left the store, so your reply will also go to their WhatsApp (at most once every 12 hours for this chat). They'll see it here next time they open the chat." : "They've left the store and gave no mobile number, so they'll only see your reply if they open the chat again on the same device."}</p>}
        <ReplyForm id={t.id} />
      </section>

      <div className="flex flex-wrap items-start gap-3">
        <form action={setChatStatus}>
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="status" value={t.status === "OPEN" ? "CLOSED" : "OPEN"} />
          <button className="btn-ghost">{t.status === "OPEN" ? "Close chat" : "Reopen chat"}</button>
        </form>
        {canSend(me.role) && (
          <details>
            <summary className="cursor-pointer py-2 text-sm text-red-700 underline">Delete chat</summary>
            <form action={deleteChat} className="mt-2 grid gap-2">
              <input type="hidden" name="id" value={t.id} />
              <p className="text-xs text-ink-soft">For spam or on request. This can&apos;t be undone.</p>
              <button className="justify-self-start rounded-full bg-red-700 px-4 py-1.5 text-sm font-bold text-white">Delete this chat for good</button>
            </form>
          </details>
        )}
      </div>
    </div>
  );
}
