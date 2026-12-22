import crypto from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/core/db";
import type { Prisma } from "@prisma/client";
import { guessCategory, orderNumberIn } from "@/lib/messaging/ticketRules";
import { notify } from "@/lib/messaging/notify";
import { WA_CHAT_PAGE } from "@/lib/messaging/waBotRules";
import { siteUrl } from "@/lib/core/site";
import { getSettings, type StoreSettings } from "@/lib/core/settings";
import { CHAT_COOKIE, CHAT_COOKIE_MAX_AGE } from "@/lib/core/cookieList";
import { CHAT_LIMITS, IDLE_CLOSE_MS, MIN_RETENTION_DAYS, cleanBody, shouldAlertReply, type ChatFrom, type ChatMessageView } from "@/lib/messaging/chatRules";

export * from "@/lib/messaging/chatRules";

/**
 * Store chat. A visitor's first message creates a ChatThread and sets the mc_chat cookie (httpOnly,
 * a random key; only its SHA-256 hash is stored), which is how their widget finds the thread again.
 * Staff answer in Admin → Customers → Store chat. If the visitor has left when staff reply and gave
 * a mobile number, the reply also goes to their WhatsApp (at most once per 12 hours per chat).
 *
 * Privacy: chats are included in the customer's data download and deleted with their account;
 * closed chats are deleted `chatRetentionDays` after the last message (daily job).
 */

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const DAY = 86_400_000;

type ThreadRow = NonNullable<Awaited<ReturnType<typeof db.chatThread.findUnique>>>;

/** The visitor's thread from their cookie (null if none, or it was deleted). */
export async function currentThread(): Promise<ThreadRow | null> {
  const token = (await cookies()).get(CHAT_COOKIE)?.value;
  if (!token || token.length < 20 || token.length > 100) return null;
  return db.chatThread.findUnique({ where: { tokenHash: hash(token) } });
}

async function newToken() {
  const token = crypto.randomBytes(24).toString("base64url");
  (await cookies()).set(CHAT_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: CHAT_COOKIE_MAX_AGE });
  return hash(token);
}

export const messageView = (m: { id: string; from: string; body: string; staffName: string | null; createdAt: Date }): ChatMessageView => ({
  id: m.id, from: m.from as ChatFrom, body: m.body, staffName: m.staffName, at: m.createdAt.toISOString(),
});

/** Messages for the visitor's widget (all, or those after `after`), and marks the thread as seen by them. */
export async function threadForVisitor(after?: Date | null) {
  const t = await currentThread();
  if (!t) return null;
  const messages = await db.chatMessage.findMany({
    where: { threadId: t.id, ...(after ? { createdAt: { gt: after } } : {}) },
    orderBy: { createdAt: "asc" },
    take: CHAT_LIMITS.threadMaxMessages,
  });
  await db.chatThread.update({ where: { id: t.id }, data: { customerSeenAt: new Date() } });
  return { status: t.status as "OPEN" | "CLOSED", hasPhone: !!t.phone, messages: messages.map(messageView) };
}

export type VisitorInput = { body: string; name?: string | null; phone?: string | null; page?: string | null; locale: string };
export type VisitorUser = { id: string; name: string | null; phone: string } | null;
export type PostResult = { ok: true; message: ChatMessageView; isNew: boolean } | { ok: false; code: "empty" | "phone_required" | "too_many" | "full" };

/**
 * Adds a visitor's message, starting a new chat when they have none (or theirs was closed).
 * `needPhone`: outside chat hours a guest must leave a mobile number so staff can reply later.
 */
export async function postVisitorMessage(input: VisitorInput, user: VisitorUser, opts: { needPhone: boolean; now?: Date }): Promise<PostResult> {
  const now = opts.now ?? new Date();
  const body = cleanBody(input.body);
  if (!body) return { ok: false, code: "empty" };
  let t = await currentThread();
  if (t?.status === "CLOSED") t = null;
  const phone = user?.phone ?? input.phone ?? t?.phone ?? null;
  if (opts.needPhone && !phone) return { ok: false, code: "phone_required" };

  if (t) {
    const [total, lastHour] = await Promise.all([
      db.chatMessage.count({ where: { threadId: t.id } }),
      db.chatMessage.count({ where: { threadId: t.id, from: "CUSTOMER", createdAt: { gt: new Date(+now - 3_600_000) } } }),
    ]);
    if (total >= CHAT_LIMITS.threadMaxMessages) return { ok: false, code: "full" };
    if (lastHour >= CHAT_LIMITS.customerPerHour) return { ok: false, code: "too_many" };
  }

  const name = cleanBody(input.name ?? "", CHAT_LIMITS.nameMax) || user?.name || null;
  const isNew = !t;
  const thread = t
    ? await db.chatThread.update({
        where: { id: t.id },
        data: {
          awaitingReply: true, lastMessageAt: now, customerSeenAt: now,
          ...(user && !t.userId ? { userId: user.id } : {}),
          ...(!t.phone && phone ? { phone } : {}),
          ...(!t.name && name ? { name } : {}),
        },
      })
    : await createTicketThread({
        tokenHash: await newToken(), userId: user?.id ?? null, name, phone, page: input.page ?? null, locale: input.locale, lastMessageAt: now, customerSeenAt: now,
        category: guessCategory(body), orderNumber: orderNumberIn(body),
      });
  const m = await db.chatMessage.create({ data: { threadId: thread.id, from: "CUSTOMER", body, createdAt: now } });

  if (isNew) {
    // Staff alert (to SALES_TEAM_EMAIL). Short, so a long message isn't copied around in full.
    await notify("EMAIL", "sales-team", "chat_new",
      `New chat on the store from ${name ?? "a visitor"}: “${body.slice(0, 160)}${body.length > 160 ? "…" : ""}” Answer it: ${siteUrl()}/admin/chats/${thread.id}`).catch(() => {});
  }
  return { ok: true, message: messageView(m), isNew };
}

/** The next ticket number (T-1001 up). Numbers are unique; a clash on a busy second gets the next one. */
export async function nextTicketNo() {
  const top = await db.chatThread.aggregate({ _max: { ticketNo: true } });
  return Math.max(1000, top._max.ticketNo ?? 0) + 1;
}

/** Creates a thread with a ticket number, retrying once if two start at the same moment. */
export async function createTicketThread(data: Omit<Prisma.ChatThreadUncheckedCreateInput, "ticketNo">) {
  const first = (body: string) => ({ category: guessCategory(body), orderNumber: orderNumberIn(body) });
  const text = typeof data.messages?.create === "object" && !Array.isArray(data.messages.create) ? String(data.messages.create.body ?? "") : "";
  for (let i = 0; ; i++) {
    try {
      return await db.chatThread.create({ data: { ...(text ? first(text) : {}), ...data, ticketNo: await nextTicketNo() } });
    } catch (e) {
      if (i >= 2 || !(e instanceof Error) || !/Unique constraint/i.test(e.message)) throw e;
    }
  }
}

/** A staff reply. Reopens a closed chat; tells the visitor on WhatsApp if they've left (see shouldAlertReply). */
export async function postStaffReply(threadId: string, staff: { name: string | null; phone: string }, raw: string, now = new Date()) {
  const body = cleanBody(raw);
  if (!body) return { ok: false as const, error: "Type a reply first." };
  const t = await db.chatThread.findUnique({ where: { id: threadId } });
  if (!t) return { ok: false as const, error: "This chat no longer exists." };
  const staffName = (staff.name?.trim().split(/\s+/)[0] || "Nutri Foodzee").slice(0, 40);
  await db.chatMessage.create({ data: { threadId, from: "STAFF", body, staffName, createdAt: now } });
  // A chat that started on WhatsApp ("Talk to us" in the menu bot): every reply goes back to WhatsApp.
  const fromWa = t.page === WA_CHAT_PAGE && !!t.phone;
  const sentAsText = fromWa ? await (await import("@/lib/messaging/waBot")).replyOnWhatsApp(threadId, t.phone!, staffName, body, now) : false;
  const alert = !sentAsText && (fromWa || shouldAlertReply(t, now));
  await db.chatThread.update({
    where: { id: threadId },
    data: { awaitingReply: false, lastMessageAt: now, staffSeenAt: now, status: "OPEN", closedAt: null, closedBy: null, ...(alert ? { replyAlertAt: now } : {}), ...(t.firstReplyAt ? {} : { firstReplyAt: now }) },
  });
  if (alert && t.phone) {
    const snippet = body.length > 300 ? `${body.slice(0, 297)}…` : body;
    await notify("WHATSAPP", t.phone, "chat_reply", `Nutri Foodzee replied to your chat: ${snippet} You can reply here on WhatsApp.`, { message: snippet });
  }
  return { ok: true as const, alerted: alert };
}

export async function setThreadStatus(threadId: string, status: "OPEN" | "CLOSED", by: string) {
  return db.chatThread.update({
    where: { id: threadId },
    data: status === "CLOSED" ? { status, closedAt: new Date(), closedBy: by, awaitingReply: false } : { status, closedAt: null, closedBy: null },
  });
}

/** Chats where the customer is waiting for an answer (admin bell). */
export const waitingChatCount = () => db.chatThread.count({ where: { status: "OPEN", awaitingReply: true } });

/**
 * Daily housekeeping: closes chats nobody has written in for 3 days (unless a reply is still owed),
 * and deletes closed chats older than the retention period.
 */
export async function runChatHousekeeping(now = new Date(), s?: StoreSettings) {
  const settings = s ?? (await getSettings());
  const keepDays = Math.max(MIN_RETENTION_DAYS, settings.chatRetentionDays);
  const closed = await db.chatThread.updateMany({
    where: { status: "OPEN", awaitingReply: false, lastMessageAt: { lt: new Date(+now - IDLE_CLOSE_MS) } },
    data: { status: "CLOSED", closedAt: now, closedBy: "auto" },
  });
  const deleted = await db.chatThread.deleteMany({ where: { status: "CLOSED", lastMessageAt: { lt: new Date(+now - keepDays * DAY) } } });
  return { closed: closed.count, deleted: deleted.count };
}
