import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";
import { newOrderAlertText, storedRecipients, type AlertRecipients } from "@/lib/orders/orderAlertRules";

/**
 * New-order alerts to staff by WhatsApp and email (Admin → Store info & banner → New-order alerts).
 * Settings: "content.orderAlerts.on" ("1" = on), ".phones" and ".emails" (one per line).
 *
 * Sent once per order, when it is really placed:
 *  - at creation, for orders that need no online payment first (COD, wallet-paid, business credit);
 *  - when an online payment (or a partial-COD advance) is received.
 * Orders entered by staff are not alerted: the person who entered it already knows.
 */
export const ORDER_ALERT_KEYS = { on: "content.orderAlerts.on", phones: "content.orderAlerts.phones", emails: "content.orderAlerts.emails" } as const;

export type OrderAlertSettings = AlertRecipients & { on: boolean };

export async function getOrderAlertSettings(): Promise<OrderAlertSettings> {
  const rows = await db.setting.findMany({ where: { key: { in: Object.values(ORDER_ALERT_KEYS) } } });
  const v = new Map(rows.map((r) => [r.key, r.value]));
  return { on: v.get(ORDER_ALERT_KEYS.on) === "1", ...storedRecipients(v.get(ORDER_ALERT_KEYS.phones) ?? "", v.get(ORDER_ALERT_KEYS.emails) ?? "") };
}

/** Sends the alert for one order. Never throws: a messaging problem must not affect the order. */
export async function sendNewOrderAlert(orderId: string): Promise<{ sent: number }> {
  try {
    const s = await getOrderAlertSettings();
    if (!s.on || (!s.phones.length && !s.emails.length)) return { sent: 0 };
    const o = await db.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, number: true, totalPaise: true, paymentMethod: true, paymentStatus: true, shipName: true, shipCity: true, shipState: true,
        businessId: true, deliveryMode: true, items: { select: { qty: true } },
      },
    });
    if (!o) return { sent: 0 };
    const text = newOrderAlertText(
      {
        number: o.number, totalPaise: o.totalPaise, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus,
        itemCount: o.items.reduce((n, i) => n + i.qty, 0), shipName: o.shipName, shipCity: o.shipCity, shipState: o.shipState,
        isBusiness: !!o.businessId, isLocal: o.deliveryMode === "LOCAL",
      },
      `${siteUrl()}/admin/orders/${o.id}`,
    );
    for (const p of s.phones) await notify("WHATSAPP", p, "staff_new_order", text);
    const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const email = { subject: `${o.businessId ? "New business order" : "New order"} ${o.number}`, text, html: `<p style="font-family:Arial,sans-serif">${esc}</p>` };
    for (const e of s.emails) await notify("EMAIL", e, "staff_new_order", text, undefined, email);
    return { sent: s.phones.length + s.emails.length };
  } catch (e) {
    console.error("new-order alert failed", orderId, e);
    return { sent: 0 };
  }
}
