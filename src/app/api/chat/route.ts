import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser, normalisePhone } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { limitRequest } from "@/lib/core/rateLimit";
import { CHAT_LIMITS, cleanPage, isOnline, postVisitorMessage, threadForVisitor } from "@/lib/messaging/chat";
import { isLocale } from "@/i18n/config";

/**
 * Store chat widget (src/components/chat/ChatWidget.tsx).
 * GET  ?after=<ISO time>  the visitor's chat (from the mc_chat cookie), all messages or only newer ones
 * POST { body, name?, phone?, page?, locale?, website? }  sends a message, starting a chat if needed
 * Replies are plain JSON with a stable `code` on errors; the widget shows its own translated text.
 */

const noStore = { "Cache-Control": "no-store" };
const off = () => NextResponse.json({ error: "Chat is not available right now.", code: "chat_off" }, { status: 403, headers: noStore });

export async function GET(req: Request) {
  const limited = limitRequest(req, "chatPoll");
  if (limited) return limited;
  const s = await getSettings();
  if (!s.chatOn) return off();
  const afterRaw = new URL(req.url).searchParams.get("after");
  const after = afterRaw && !Number.isNaN(Date.parse(afterRaw)) ? new Date(afterRaw) : null;
  const [thread, user] = await Promise.all([threadForVisitor(after), afterRaw ? Promise.resolve(undefined) : currentUser()]);
  return NextResponse.json({
    online: isOnline(new Date(), s.chatOpenHour, s.chatCloseHour),
    thread,
    // Only on the first load (no `after`): whether they're signed in, so the form can skip name and mobile.
    ...(user !== undefined ? { me: user ? { name: user.name?.split(/\s+/)[0] ?? null } : null } : {}),
  }, { headers: noStore });
}

const schema = z.object({
  body: z.string().max(CHAT_LIMITS.bodyMax * 2),
  name: z.string().max(200).optional().nullable(),
  phone: z.string().max(20).optional().nullable(),
  page: z.string().max(500).optional().nullable(),
  locale: z.string().max(5).optional(),
  website: z.string().optional(),
});

const ERR: Record<string, [string, number]> = {
  empty: ["Type a message first.", 400],
  phone_required: ["Please add your mobile number so we can reply.", 400],
  phone_invalid: ["Enter a valid 10-digit mobile number", 400],
  too_many: ["You've sent a lot of messages. Please wait a little for our reply.", 429],
  full: ["This chat is full. Please start a new one or WhatsApp us.", 409],
};
const fail = (code: keyof typeof ERR) => NextResponse.json({ error: ERR[code][0], code: `chat_${code}` }, { status: ERR[code][1], headers: noStore });

export async function POST(req: Request) {
  const limited = limitRequest(req, "chatSend");
  if (limited) return limited;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("empty");
  const d = parsed.data;
  const s = await getSettings();
  if (!s.chatOn) return off();
  if (d.website) return NextResponse.json({ ok: true }, { headers: noStore }); // spam trap: looks sent, stores nothing

  let phone: string | null = null;
  if (d.phone?.trim()) {
    phone = normalisePhone(d.phone);
    if (!phone) return fail("phone_invalid");
  }
  const user = await currentUser();
  const online = isOnline(new Date(), s.chatOpenHour, s.chatCloseHour);
  const locale = isLocale(d.locale) ? d.locale : "en";
  const r = await postVisitorMessage(
    { body: d.body, name: d.name, phone, page: cleanPage(d.page), locale },
    user ? { id: user.id, name: user.name, phone: user.phone } : null,
    { needPhone: !online && !user },
  );
  if (!r.ok) return fail(r.code);
  return NextResponse.json({ ok: true, message: r.message, isNew: r.isNew }, { headers: noStore });
}
