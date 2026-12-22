import crypto from "node:crypto";
import { db } from "@/lib/core/db";
import { notify, sendWhatsAppText } from "@/lib/messaging/notify";
import { normalisePhone } from "@/lib/auth/auth";
import { siteUrl } from "@/lib/core/site";
import { getSettings } from "@/lib/core/settings";
import { activeOffers } from "@/lib/marketing/offers";
import { CHAT_LIMITS, cleanBody, isOnline } from "@/lib/messaging/chatRules";
import { BOT_TEXT, RecentIds, WA_CHAT_PAGE, WA_SESSION_MS, botIntent, botLang, hoursText, offersReply, trackReply, type BotIntent } from "@/lib/messaging/waBotRules";

/**
 * WhatsApp menu bot (client questionnaire 8.6 / 8.7). Answers customers who message the store's WhatsApp number
 * with a menu (Shop, Track my order, Offers, Bulk enquiry, Talk to us) in English or Tamil.
 * "Talk to us" opens a chat in Admin → Store chat; the customer's next messages go there, and staff replies go
 * back to their WhatsApp. Switch it off with Settings → "WhatsApp menu bot". Rules: src/lib/messaging/waBotRules.ts.
 */

const recent = new RecentIds();

export type BotOutcome = { intent: BotIntent | "CHAT" | null; reply: string | null };

export async function handleBotMessage(msg: { id: string; from: string; text: string }, now = new Date()): Promise<BotOutcome> {
  const s = await getSettings();
  if (!s.whatsappBot || !recent.firstTime(msg.id)) return { intent: null, reply: null };
  const phone = normalisePhone(msg.from);
  if (!phone) return { intent: null, reply: null };
  const intent = botIntent(msg.text);

  // In a "Talk to us" chat, anything that isn't a menu choice goes to staff.
  const open = await db.chatThread.findFirst({ where: { phone, page: WA_CHAT_PAGE, status: "OPEN" }, orderBy: { lastMessageAt: "desc" } });
  if (open && (intent === null || intent === "HUMAN")) {
    const body = cleanBody(msg.text);
    const count = await db.chatMessage.count({ where: { threadId: open.id } });
    if (body && count < CHAT_LIMITS.threadMaxMessages) {
      await db.chatMessage.create({ data: { threadId: open.id, from: "CUSTOMER", body, createdAt: now } });
      await db.chatThread.update({ where: { id: open.id }, data: { awaitingReply: true, lastMessageAt: now, customerSeenAt: now } });
    }
    return { intent: "CHAT", reply: null };
  }

  const user = await db.user.findFirst({ where: { phone }, select: { id: true, name: true, language: true } });
  const lang = botLang(msg.text, user?.language);
  const T = BOT_TEXT[lang];
  const site = siteUrl();
  let reply: string;
  switch (intent) {
    case "SHOP":
      reply = T.shop(site);
      break;
    case "TRACK": {
      const orders = await db.order.findMany({ where: { shipPhone: phone }, select: { number: true, status: true, courier: true, awb: true }, orderBy: { createdAt: "desc" }, take: 3 });
      reply = trackReply(orders, lang, site);
      break;
    }
    case "OFFERS":
      reply = offersReply(await activeOffers(now), lang, site, s.freeShippingAbovePaise);
      break;
    case "BULK":
      reply = T.bulk(site);
      break;
    case "HUMAN": {
      const thread = await (await import("@/lib/messaging/chat")).createTicketThread({
        tokenHash: crypto.createHash("sha256").update(crypto.randomBytes(24)).digest("hex"),
        userId: user?.id ?? null, name: user?.name ?? null, phone, page: WA_CHAT_PAGE, locale: lang, lastMessageAt: now, customerSeenAt: now,
        messages: { create: { from: "CUSTOMER", body: lang === "ta" ? "(WhatsApp: எங்களுடன் பேச விரும்புகிறார்)" : "(WhatsApp: asked to talk to us)", createdAt: now } },
      });
      await notify("EMAIL", "sales-team", "chat_new", `${user?.name ?? "A customer"} (${phone}) asked to talk to us on WhatsApp. Answer in Admin → Store chat: ${site}/admin/chats/${thread.id}`).catch(() => {});
      const hours = hoursText(s.chatOpenHour, s.chatCloseHour);
      reply = isOnline(now, s.chatOpenHour, s.chatCloseHour) ? T.humanOpen(hours) : T.humanClosed(hours);
      break;
    }
    case "MENU":
      reply = T.menu(site);
      break;
    default:
      reply = `${T.notUnderstood}\n\n${T.menu(site)}`;
  }
  await sendWhatsAppText(phone, "wa_bot", reply);
  return { intent, reply };
}

/** Staff reply to a chat that started on WhatsApp: sent as WhatsApp text while Meta's 24-hour window is open. */
export async function replyOnWhatsApp(threadId: string, phone: string, staffName: string, body: string, now = new Date()) {
  const last = await db.chatMessage.findFirst({ where: { threadId, from: "CUSTOMER" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (!last || +now - +last.createdAt > WA_SESSION_MS) return false; // outside the window: the template alert is used instead
  await sendWhatsAppText(phone, "wa_chat_reply", `${staffName} (Nutri Foodzee): ${body.slice(0, CHAT_LIMITS.bodyMax)}`);
  return true;
}
