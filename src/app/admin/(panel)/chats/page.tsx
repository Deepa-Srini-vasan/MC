import Link from "next/link";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { isOnline } from "@/lib/messaging/chatRules";
import { pageGuard } from "../guard";
import { AutoRefresh } from "./AutoRefresh";
import type { Prisma } from "@prisma/client";
import { REPLY_TARGET_HOURS, TICKET_CATEGORIES, TICKET_PRIORITIES, isOverdue, ticketRef } from "@/lib/messaging/ticketRules";

export const metadata = { title: "Support tickets" };

const TAB_LABEL = { waiting: "Waiting for a reply", overdue: "Overdue", mine: "Assigned to me", unassigned: "Unassigned", open: "Open", closed: "Resolved" } as const;
type Tab = keyof typeof TAB_LABEL;

/** Overdue = waiting longer than the priority's reply target (src/lib/messaging/ticketRules.ts). */
function tabWhere(tab: Tab, meId: string, now: Date): Prisma.ChatThreadWhereInput {
  const h = (n: number) => new Date(+now - n * 3_600_000);
  switch (tab) {
    case "waiting": return { status: "OPEN", awaitingReply: true };
    case "overdue": return { status: "OPEN", awaitingReply: true, OR: (Object.keys(REPLY_TARGET_HOURS) as (keyof typeof REPLY_TARGET_HOURS)[]).map((p) => ({ priority: p, lastMessageAt: { lt: h(REPLY_TARGET_HOURS[p]) } })) };
    case "mine": return { status: "OPEN", assigneeId: meId };
    case "unassigned": return { status: "OPEN", assigneeId: null };
    case "open": return { status: "OPEN" };
    case "closed": return { status: "CLOSED" };
  }
}
const PRIORITY_PILL: Record<string, string> = { URGENT: "bg-red-700 text-white", HIGH: "bg-[#ffe3d6] text-[#8a3b12]", LOW: "bg-line text-ink-soft" };

const LANG: Record<string, string> = { en: "English", ta: "Tamil", hi: "Hindi", te: "Telugu", ml: "Malayalam", kn: "Kannada" };

function ago(d: Date, now: Date) {
  const m = Math.round((+now - +d) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
}

export default async function Chats({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await pageGuard("customers");
  const { tab: raw } = await searchParams;
  const tab: Tab = raw && raw in TAB_LABEL ? (raw as Tab) : "waiting";
  const now = new Date();
  const [s, counts, threads, staff] = await Promise.all([
    getSettings(),
    Promise.all((Object.keys(TAB_LABEL) as Tab[]).map((k) => db.chatThread.count({ where: tabWhere(k, me.id, now) }))),
    db.chatThread.findMany({
      where: tabWhere(tab, me.id, now),
      orderBy: { lastMessageAt: tab === "waiting" ? "asc" : "desc" },
      take: 100,
      include: { messages: { orderBy: { createdAt: "desc" }, take: 1 } },
    }),
    db.user.findMany({ where: { role: { not: "CUSTOMER" } }, select: { id: true, name: true, phone: true } }),
  ]);
  const staffName = new Map(staff.map((u) => [u.id, u.name ?? u.phone]));
  const online = isOnline(now, s.chatOpenHour, s.chatCloseHour);

  return (
    <div className="grid gap-5">
      <AutoRefresh everyMs={15_000} />
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="page-title">Support tickets</h1>
          <Link href="/admin/chats/new" className="btn-primary py-1.5">Log a call or email</Link>
        </div>
        <p className="max-w-3xl text-sm text-ink-soft">
          Store chat, WhatsApp “talk to us” and logged calls, as tickets. {s.chatOn ? <>Visitors see you as <b>{online ? "online" : "away"}</b> now (hours {s.chatOpenHour}:00–{s.chatCloseHour}:00 IST). If a visitor has left when you reply and gave a mobile number, your reply also goes to their WhatsApp.</> : <b>The chat button is off.</b>}{" "}
          <Link href="/admin/settings#chatOn" className="underline">Chat settings</Link>
        </p>
      </div>

      <nav aria-label="Chat lists" className="flex flex-wrap gap-2">
        {(Object.keys(TAB_LABEL) as Tab[]).map((k, i) => (
          <Link key={k} href={`/admin/chats?tab=${k}`} aria-current={k === tab ? "page" : undefined}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${k === tab ? "bg-leaf-700 text-white" : "border border-line bg-white hover:border-leaf-500"}`}>
            {TAB_LABEL[k]} <span className={`tnum ${k === "overdue" && counts[i] && k !== tab ? "text-red-700" : ""}`}>({counts[i]})</span>
          </Link>
        ))}
      </nav>

      <div className="card divide-y divide-line">
        {threads.length === 0 && <p className="px-5 py-8 text-center text-ink-soft">{tab === "waiting" ? "No one is waiting. 🎉" : "No chats here."}</p>}
        {threads.map((t) => {
          const last = t.messages[0];
          return (
            <Link key={t.id} href={`/admin/chats/${t.id}`} className="grid gap-1 px-5 py-3 hover:bg-paper sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <p className="font-bold">
                  <span className="mr-2 font-mono text-xs font-normal text-ink-soft">{ticketRef(t.ticketNo)}</span>
                  {t.name ?? "Visitor"}
                  {t.phone && <span className="ml-2 font-normal text-ink-soft tnum">{t.phone}</span>}
                  {t.userId && <span className="pill ml-2 bg-leaf-100 text-leaf-800">Customer</span>}
                  {t.status === "OPEN" && t.awaitingReply && <span className="pill ml-2 bg-[#ffe3d6] text-[#8a3b12]">Waiting</span>}
                  {t.locale !== "en" && <span className="pill ml-2 bg-line text-ink-soft">{LANG[t.locale] ?? t.locale}</span>}
                  {isOverdue(t, now) && <span className="pill ml-2 bg-red-700 text-white">Overdue</span>}
                </p>
                <p className="flex flex-wrap gap-1.5 text-xs text-ink-soft">
                  <span className="pill bg-grain-50 text-grain-700">{TICKET_CATEGORIES[t.category as keyof typeof TICKET_CATEGORIES] ?? t.category}</span>
                  {t.priority !== "NORMAL" && <span className={`pill ${PRIORITY_PILL[t.priority] ?? "bg-line"}`}>{TICKET_PRIORITIES[t.priority as keyof typeof TICKET_PRIORITIES] ?? t.priority}</span>}
                  {t.orderNumber && <span className="pill bg-line font-mono">{t.orderNumber}</span>}
                  <span>{t.assigneeId ? `→ ${staffName.get(t.assigneeId) ?? "staff"}` : "Unassigned"}</span>
                </p>
                {last && <p className="truncate text-sm text-ink-soft">{last.from === "STAFF" ? `${last.staffName ?? "Staff"}: ` : ""}{last.body}</p>}
              </div>
              <p className="text-xs text-ink-soft sm:text-right">{ago(t.lastMessageAt, now)}{t.page ? <><br />from {t.page}</> : null}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
