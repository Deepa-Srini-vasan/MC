import Link from "next/link";
import { WA_CHAT_PAGE } from "@/lib/messaging/waBotRules";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { canSend } from "@/lib/marketing/campaigns";
import { waHref } from "@/lib/content/storeContent";
import { pageGuard } from "../../guard";
import { addTicketNote, deleteChat, setChatStatus, updateTicket } from "../../../chatActions";
import { ActionForm } from "../../products/ActionForm";
import { nextTicketNo } from "@/lib/messaging/chat";
import { ROLE_ACCESS, STAFF_ROLES } from "@/lib/auth/auth";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, REPLY_TARGET_HOURS, replyDueAt, ticketRef } from "@/lib/messaging/ticketRules";
import { AutoRefresh } from "../AutoRefresh";
import { ReplyForm } from "./ReplyForm";

export const metadata = { title: "Chat" };

const LANG: Record<string, string> = { en: "English", ta: "Tamil", hi: "Hindi", te: "Telugu", ml: "Malayalam", kn: "Kannada" };
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default async function ChatThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("customers");
  const { id } = await params;
  const found = await db.chatThread.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" } }, notes: { orderBy: { createdAt: "asc" } } } });
  if (!found) notFound();
  // Chats from before tickets get their number the first time staff open them.
  const ticketNo = found.ticketNo ?? (await db.chatThread.update({ where: { id }, data: { ticketNo: await nextTicketNo() } }).catch(() => null))?.ticketNo ?? null;
  const t = { ...found, ticketNo };
  await db.chatThread.update({ where: { id }, data: { staffSeenAt: new Date() } });
  const [staff, order] = await Promise.all([
    db.user.findMany({ where: { role: { in: STAFF_ROLES.filter((r) => ROLE_ACCESS[r]?.includes("customers")) }, deletedAt: null }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" } }),
    t.orderNumber ? db.order.findUnique({ where: { number: t.orderNumber }, select: { id: true, number: true, status: true } }) : null,
  ]);
  const due = replyDueAt(t);
  const customer = t.userId ? await db.user.findUnique({ where: { id: t.userId }, select: { id: true, name: true, phone: true, deletedAt: true } }) : null;
  const visitorHere = !!t.customerSeenAt && Date.now() - +t.customerSeenAt < 2 * 60_000;
  const wa = t.phone ? waHref(t.phone) : "";

  return (
    <div className="grid max-w-3xl gap-5">
      <AutoRefresh everyMs={5_000} />
      <div>
        <Link href="/admin/chats" className="text-sm text-ink-soft hover:underline">← Support tickets</Link>
        <h1 className="page-title">
          <span className="mr-2 font-mono text-lg text-ink-soft">{ticketRef(t.ticketNo)}</span>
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

      <section className="card grid gap-3 p-5" aria-labelledby="tk-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="tk-h" className="font-bold">Ticket</h2>
          <p className="text-xs text-ink-soft">
            {due ? <>Reply due <b className={due < new Date() ? "text-red-700" : ""}>{when(due)}</b> ({REPLY_TARGET_HOURS[t.priority as keyof typeof REPLY_TARGET_HOURS] ?? 24} h target)</> : "No reply owed"}
            {t.firstReplyAt && <> · first reply {when(t.firstReplyAt)}</>}
            {order && <> · <Link href={`/admin/orders/${order.id}`} className="underline">Order {order.number}</Link> ({order.status.toLowerCase().replace(/_/g, " ")})</>}
          </p>
        </div>
        <ActionForm action={updateTicket} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="id" value={t.id} />
          <div><label className="label" htmlFor="tk-cat">Category</label>
            <select id="tk-cat" name="category" defaultValue={t.category} className="input">{Object.entries(TICKET_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className="label" htmlFor="tk-pri">Priority</label>
            <select id="tk-pri" name="priority" defaultValue={t.priority} className="input">{Object.entries(TICKET_PRIORITIES).map(([k, l]) => <option key={k} value={k}>{l} (reply in {REPLY_TARGET_HOURS[k as keyof typeof REPLY_TARGET_HOURS]} h)</option>)}</select></div>
          <div><label className="label" htmlFor="tk-as">Assigned to</label>
            <select id="tk-as" name="assigneeId" defaultValue={t.assigneeId ?? ""} className="input"><option value="">Nobody yet</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name ?? s.phone}{s.id === me.id ? " (me)" : ""}</option>)}</select></div>
          <div><label className="label" htmlFor="tk-ord">Order number</label>
            <input id="tk-ord" name="orderNumber" defaultValue={t.orderNumber ?? ""} placeholder="NFZ-100021" className="input font-mono" /></div>
          <button className="btn-primary justify-self-start sm:col-span-2">Save ticket</button>
        </ActionForm>
      </section>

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

      <section className="card grid gap-3 border-dashed p-5" aria-labelledby="notes-h">
        <h2 id="notes-h" className="font-bold">Staff notes <span className="text-xs font-normal text-ink-soft">(the customer never sees these)</span></h2>
        {t.notes.map((n) => <p key={n.id} className="whitespace-pre-wrap rounded-xl bg-grain-50 px-3 py-2 text-sm"><span className="text-xs text-ink-soft">{n.staffName} · {when(n.createdAt)}</span><br />{n.body}</p>)}
        <ActionForm action={addTicketNote} reset className="grid gap-2">
          <input type="hidden" name="id" value={t.id} />
          <label htmlFor="note" className="sr-only">Note</label>
          <textarea id="note" name="body" rows={2} maxLength={2000} required className="input" placeholder="E.g. Called the courier; parcel is at the Salem hub." />
          <button className="btn-ghost justify-self-start">Add note</button>
        </ActionForm>
      </section>

      <div className="flex flex-wrap items-start gap-3">
        <form action={setChatStatus}>
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="status" value={t.status === "OPEN" ? "CLOSED" : "OPEN"} />
          <button className="btn-ghost">{t.status === "OPEN" ? "Mark resolved (close)" : "Reopen ticket"}</button>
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
