import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { checkPincode } from "@/lib/shipping/shipping";
import { quoteCart } from "@/lib/catalog/pricing";
import { scoreCod } from "@/lib/orders/codRisk";
import { localModeFor } from "@/lib/shipping/localBooking";
import { COUNTED } from "@/lib/marketing/segments";
import { addressLine, cleanLines, pickAddress, pickMethod, type OneTapMethod, type OneTapReason } from "@/lib/auth/oneTapRules";

/** One-tap checkout: who can use it, where it goes and what it costs (rules in oneTapRules.ts). */
export type Ready = { ok: true; userId: string; address: { id: string; name: string; phone: string; line1: string; line2: string | null; city: string; state: string; pincode: string }; codPincode: boolean; lastMethod: string | null };

export async function oneTapReadiness(uid: string | null | undefined): Promise<Ready | { ok: false; reason: OneTapReason }> {
  const s = await getSettings();
  if (!s.oneTapOn) return { ok: false, reason: "off" };
  if (!uid) return { ok: false, reason: "login" };
  const user = await db.user.findUnique({
    where: { id: uid },
    select: { blocked: true, deletedAt: true, business: { select: { id: true } }, membership: { select: { id: true } }, addresses: { select: { id: true, isDefault: true, name: true, phone: true, line1: true, line2: true, city: true, state: true, pincode: true } } },
  });
  if (!user || user.blocked || user.deletedAt) return { ok: false, reason: "blocked" };
  if (user.business || user.membership) return { ok: false, reason: "business" };
  const address = pickAddress(user.addresses);
  if (!address) return { ok: false, reason: "no_address" };
  const pin = await checkPincode(address.pincode);
  if (!pin.serviceable) return { ok: false, reason: "not_serviceable" };
  // Our own riders deliver here and the customer must pick a time: that needs the full checkout.
  if (await localModeFor(address.pincode)) return { ok: false, reason: "local_slot" };
  const last = await db.order.findFirst({ where: { ...COUNTED, userId: uid }, orderBy: { createdAt: "desc" }, select: { paymentMethod: true } });
  return { ok: true, userId: uid, address, codPincode: pin.codAllowed, lastMethod: last?.paymentMethod ?? null };
}

export const oneTapShow = (r: Ready) => ({ addressLine: addressLine(r.address), pincode: r.address.pincode });

export async function oneTapPrice(r: Ready, lines: NonNullable<ReturnType<typeof cleanLines>>) {
  const base = { userId: r.userId, codAllowedForPincode: r.codPincode, prepaidDiscount: true, destination: { pincode: r.address.pincode, state: r.address.state } };
  let method: OneTapMethod = r.lastMethod === "COD" ? "COD" : "ONLINE";
  let quote = await quoteCart(lines, { ...base, paymentMethod: method });
  if (method === "COD") {
    const risk = await scoreCod({ userId: r.userId, phone: r.address.phone, pincode: r.address.pincode, totalPaise: quote.totalPaise, address: r.address });
    method = pickMethod(r.lastMethod, { pincode: r.codPincode, order: quote.codAllowed, blocked: risk.blocked, advanceRequired: risk.advanceRequired });
    if (method === "ONLINE") quote = await quoteCart(lines, { ...base, paymentMethod: "ONLINE" });
  }
  return { method, quote };
}

