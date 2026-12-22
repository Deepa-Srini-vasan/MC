import { db } from "@/lib/core/db";
import { getStoreContent } from "@/lib/content/storeContent";
import { parseAdMatch, purchaseEvent } from "@/lib/marketing/metaCapiRules";

/** On when the Conversions API token is set and a Meta Pixel id is saved in Admin → Store content. */
export const metaCapiConfigured = () => !!process.env.META_CAPI_TOKEN;
const API_VERSION = process.env.META_CAPI_VERSION || "v21.0";

/**
 * Sends the Purchase event for a paid order, once. Only for orders whose customer accepted analytics
 * cookies (adMatch is only stored then). Never throws: a failure is logged and the order is not affected.
 * Afterwards the stored browser details (cookies, IP, user agent) are cleared.
 */
export async function sendPurchaseToMeta(orderId: string) {
  try {
    const token = process.env.META_CAPI_TOKEN;
    if (!token) return "off";
    const content = await getStoreContent();
    if (!content.trackingOn || !content.metaPixelId) return "off";
    const o = await db.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { email: true } } } });
    if (!o || o.capiSentAt || o.channel === "B2B") return "skip";
    const match = parseAdMatch(o.adMatch);
    if (!match) return "no-consent";
    const event = purchaseEvent(o, o.user.email, match, process.env.SITE_URL || "http://localhost:3000");
    const body: Record<string, unknown> = { data: [event] };
    if (process.env.META_CAPI_TEST_CODE) body.test_event_code = process.env.META_CAPI_TEST_CODE;
    const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${content.metaPixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error(`[meta-capi] ${o.number}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
      return "error";
    }
    await db.order.update({ where: { id: o.id }, data: { capiSentAt: new Date(), adMatch: null } });
    return "sent";
  } catch (e) {
    console.error("[meta-capi]", e instanceof Error ? e.message : e);
    return "error";
  }
}
