import { db } from "@/lib/core/db";
import { changeOrderStatus } from "@/lib/orders/orders";
import { notify } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { logActivity } from "@/lib/core/audit";
import { heldAsDuplicate } from "@/lib/orders/orderTags";
import { normalisePhone } from "@/lib/auth/auth";
import { COD_REMINDER_NOTE, REPLY_WINDOW_MS, codFollowupStep, orderNumbersIn, ordersForReply, replyIntent } from "@/lib/orders/codConfirmRules";

/**
 * Cash-on-delivery confirmation without staff: the customer's WhatsApp reply (YES / NO) confirms or cancels
 * their pending COD order, and the scheduled job reminds once and then cancels COD orders nobody confirmed.
 * Rules are in src/lib/orders/codConfirmRules.ts; the webhook is src/app/api/whatsapp/webhook/route.ts.
 */

export type ReplyOutcome = { intent: "YES" | "NO" | null; confirmed: string[]; cancelled: string[]; held: string[] };

/** Acts on one customer WhatsApp message. `from` is the sender as Meta gives it (e.g. "919876543210"). */
export async function handleCodReply(from: string, text: string): Promise<ReplyOutcome> {
  const out: ReplyOutcome = { intent: replyIntent(text), confirmed: [], cancelled: [], held: [] };
  const phone = normalisePhone(from);
  if (!out.intent || !phone) return out;
  const pending = await db.order.findMany({
    where: { status: "COD_CONFIRM", shipPhone: phone, createdAt: { gt: new Date(Date.now() - REPLY_WINDOW_MS) } },
    select: { id: true, number: true, duplicateCheck: true },
    orderBy: { createdAt: "desc" },
  });
  for (const o of ordersForReply(pending, orderNumbersIn(text))) {
    // A possible duplicate waits for staff (Admin → order → Not a duplicate), as in the bulk confirm.
    if (out.intent === "YES" && heldAsDuplicate(o)) {
      out.held.push(o.number);
      continue;
    }
    try {
      if (out.intent === "YES") {
        await changeOrderStatus(o.id, "CONFIRMED", "customer", { note: "Confirmed by WhatsApp reply", onlyFrom: ["COD_CONFIRM"] });
        out.confirmed.push(o.number);
      } else {
        await changeOrderStatus(o.id, "CANCELLED", "customer", { note: "Cancelled by WhatsApp reply", onlyFrom: ["COD_CONFIRM"], cancel: { by: "CUSTOMER", reason: "COD_DECLINED" } });
        out.cancelled.push(o.number);
      }
    } catch {
      // Staff moved it meanwhile, or Meta sent the same message twice: nothing to do.
    }
  }
  if (out.confirmed.length || out.cancelled.length) {
    await logActivity("customer", "orders", out.intent === "YES" ? "COD confirmed by WhatsApp" : "COD cancelled by WhatsApp", {
      target: [...out.confirmed, ...out.cancelled].join(", "),
      detail: `Reply: ${text.slice(0, 80)}`,
    }).catch(() => {});
  }
  return out;
}

/**
 * Scheduled (every 5 minutes, with the payments job): one reminder for COD orders still unconfirmed after
 * codReminderHours, then cancel after codAutoCancelHours so stock isn't held for orders nobody wants.
 */
export async function runCodFollowups(now = new Date()) {
  const s = await getSettings();
  if (s.codAutoCancelHours <= 0 && s.codReminderHours <= 0) return { reminded: 0, cancelled: 0 };
  const oldest = Math.min(...[s.codReminderHours, s.codAutoCancelHours].filter((h) => h > 0));
  const orders = await db.order.findMany({
    where: { status: "COD_CONFIRM", createdAt: { lt: new Date(now.getTime() - oldest * 3600_000) } },
    select: { id: true, number: true, shipPhone: true, createdAt: true, customerDeletedAt: true, events: { where: { note: COD_REMINDER_NOTE }, select: { id: true }, take: 1 } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  let reminded = 0, cancelled = 0;
  for (const o of orders) {
    const ageHours = (now.getTime() - o.createdAt.getTime()) / 3600_000;
    const step = codFollowupStep(ageHours, o.events.length > 0, s);
    if (step === "cancel") {
      const done = await changeOrderStatus(o.id, "CANCELLED", "system", {
        note: `Not confirmed within ${s.codAutoCancelHours} hours`,
        onlyFrom: ["COD_CONFIRM"],
        cancel: { by: "SYSTEM", reason: "COD_UNCONFIRMED" },
      }).catch(() => null);
      if (done) cancelled++;
    } else if (step === "remind") {
      if (!o.customerDeletedAt) {
        // Same approved template as the first message ("Please reply YES to confirm…").
        await notify("WHATSAPP", o.shipPhone, "order_cod_confirm", `Please reply YES to confirm your cash-on-delivery order ${o.number}.`, { orderNumber: o.number }).catch(() => {});
      }
      await db.orderEvent.create({ data: { orderId: o.id, status: "COD_CONFIRM", actor: "system", note: COD_REMINDER_NOTE } });
      reminded++;
    }
  }
  return { reminded, cancelled };
}
