import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { handleCodReply } from "@/lib/orders/codConfirm";
import { handleBotMessage } from "@/lib/messaging/waBot";
import { inboundMessages, signatureOk } from "@/lib/orders/codConfirmRules";
import { reportError } from "@/lib/core/monitor";

/**
 * WhatsApp Cloud API webhook (Meta App → WhatsApp → Configuration → Webhook), subscribed to "messages".
 * - Callback URL: <SITE_URL>/api/whatsapp/webhook
 * - Verify token: the value of WHATSAPP_VERIFY_TOKEN
 * - Requests are signed with the app secret: set WHATSAPP_APP_SECRET (Meta App → Settings → Basic).
 * A customer replying YES / NO to "Please reply YES to confirm your cash-on-delivery order" confirms or
 * cancels it (src/lib/orders/codConfirm.ts). Any other message goes to the menu bot (src/lib/messaging/waBot.ts).
 * In local development, with no WHATSAPP_APP_SECRET, unsigned requests are accepted so it can be tested with curl.
 */

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function GET(req: Request) {
  const u = new URL(req.url);
  const want = process.env.WHATSAPP_VERIFY_TOKEN;
  const token = u.searchParams.get("hub.verify_token") ?? "";
  if (u.searchParams.get("hub.mode") === "subscribe" && want && same(token, want)) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return NextResponse.json({ error: "Not allowed" }, { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.WHATSAPP_APP_SECRET;
  const devUnsigned = !secret && process.env.NODE_ENV !== "production";
  if (!devUnsigned && !signatureOk(raw, req.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  const results = [];
  for (const m of inboundMessages(payload)) {
    try {
      const cod = await handleCodReply(m.from, m.text);
      const handled = cod.confirmed.length + cod.cancelled.length + cod.held.length > 0;
      results.push(handled ? cod : { cod, bot: await handleBotMessage(m) });
    } catch (e) {
      await reportError(e, { where: "whatsapp/webhook" });
    }
  }
  // Always 200 for a signed request, so Meta doesn't keep retrying messages we chose to ignore.
  return NextResponse.json({ ok: true, ...(devUnsigned ? { results } : {}) });
}
