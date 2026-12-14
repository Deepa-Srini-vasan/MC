import Link from "next/link";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { isOnline } from "@/lib/chatRules";
import { pageGuard } from "../guard";
import { AutoRefresh } from "./AutoRefresh";

export const metadata = { title: "Store chat" };

const TABS = {
  waiting: { label: "Waiting for a reply", where: { status: "OPEN", awaitingReply: true } },
  open: { label: "Open", where: { status: "OPEN" } },
  closed: { label: "Closed", where: { status: "CLOSED" } },
} as const;
type Tab = keyof typeof TABS;

const LANG: Record<string, string> = { en: "English", ta: "Tamil", hi: "Hindi" };

function ago(d: Date, now: Date) {
  const m = Math.round((+now - +d) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
}

export default async function Chats({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await pageGuard("customers");
  const { tab: raw } = await searchParams;
  const tab: Tab = raw && raw in TABS ? (raw as Tab) : "waiting";
  const now = new Date();
  const [s, counts, threads] = await Promise.all([
    getSettings(),
    Promise.all((Object.keys(TABS) as Tab[]).map((k) => db.chatThread.count({ where: TABS[k].where }))),
    db.chatThread.findMany({
      where: TABS[tab].where,
      orderBy: { lastMessageAt: tab === "waiting" ? "asc" : "desc" },
      take: 100,
      include: { messages: { orderBy: { createdAt: "desc" }, take: 1 } },
    }),
  ]);
  const online = isOnline(now, s.chatOpenHour, s.chatCloseHour);

  return (
    <div className="grid gap-5">
      <AutoRefresh everyMs={15_000} />
      <div>
        <h1 className="text-2xl font-bold">Store chat</h1>
        <p className="max-w-3xl text-sm text-ink-soft">
          Messages from the chat button on the store. {s.chatOn ? <>Visitors see you as <b>{online ? "online" : "away"}</b> now (hours {s.chatOpenHour}:00–{s.chatCloseHour}:00 IST). If a visitor has left when you reply and gave a mobile number, your reply also goes to their WhatsApp.</> : <b>The chat button is off.</b>}{" "}
          <Link href="/admin/settings#chatOn" className="underline">Chat settings</Link>
        </p>
      </div>

      <nav aria-label="Chat lists" className="flex flex-wrap gap-2">
        {(Object.keys(TABS) as Tab[]).map((k, i) => (
          <Link key={k} href={`/admin/chats?tab=${k}`} aria-current={k === tab ? "page" : undefined}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${k === tab ? "bg-leaf-700 text-white" : "border border-line bg-white hover:border-leaf-500"}`}>
            {TABS[k].label} <span className="tnum">({counts[i]})</span>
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
                  {t.name ?? "Visitor"}
                  {t.phone && <span className="ml-2 font-normal text-ink-soft tnum">{t.phone}</span>}
                  {t.userId && <span className="pill ml-2 bg-leaf-100 text-leaf-800">Customer</span>}
                  {t.status === "OPEN" && t.awaitingReply && <span className="pill ml-2 bg-[#ffe3d6] text-[#8a3b12]">Waiting</span>}
                  {t.locale !== "en" && <span className="pill ml-2 bg-line text-ink-soft">{LANG[t.locale] ?? t.locale}</span>}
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
