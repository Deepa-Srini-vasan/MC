import type { Order } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { gatewayChargePaise } from "@/lib/orders/codRisk";
import { cashfreeEnabled, razorpayEnabled, testPaymentsEnabled } from "@/lib/payments/payments";
import { cashfreeRefund, findCashfreeRefund } from "@/lib/payments/cashfree";
import { RefundRefused } from "@/lib/payments/gatewayRules";

/**
 * Refunds sent back to the customer's card / UPI / bank through the gateway they paid with (Razorpay or
 * Cashfree), from the staff refund form ("Payment gateway (automatic)"). src/lib/orders/refunds.ts records it.
 * In local development without gateway keys, orders paid on the test payment screen get a simulated refund.
 */

export type RefundGateway = "RAZORPAY" | "CASHFREE" | "TEST";
export type GatewayRefundPlan = { gateway: RefundGateway; paymentId: string; cashfreeOrderId: string | null; maxPaise: number };

/** The payment reference that took money online: the full payment, or the COD advance. */
const onlineRef = (o: Pick<Order, "paymentMethod" | "paymentRef" | "codAdvanceRef" | "codAdvancePaid">) =>
  o.paymentMethod === "COD" ? (o.codAdvancePaid ? o.codAdvanceRef : null) : o.paymentRef;

export function gatewayOf(ref: string | null | undefined): RefundGateway | null {
  if (!ref) return null;
  if (ref.startsWith("pay_")) return "RAZORPAY";
  if (ref.startsWith("cf_")) return "CASHFREE";
  if (ref.startsWith("test_")) return "TEST";
  return null;
}

/** Whether, and up to how much, this order can be refunded automatically through its gateway. */
export async function gatewayRefundPlan(o: Order): Promise<GatewayRefundPlan | { error: string }> {
  const ref = onlineRef(o);
  const gateway = gatewayOf(ref);
  if (!ref || !gateway) return { error: "This order wasn't paid online through Razorpay or Cashfree, so it can't be refunded automatically. Choose UPI or bank transfer and refund by hand." };
  if (gateway === "RAZORPAY" && !razorpayEnabled()) return { error: "Razorpay keys aren't set on this server." };
  if (gateway === "CASHFREE" && (!cashfreeEnabled() || !o.cashfreeOrderId)) return { error: "Cashfree isn't set up on this server, or the Cashfree order id is missing." };
  if (gateway === "TEST" && !testPaymentsEnabled()) return { error: "Test payments can't be refunded here." };
  const earlier = await db.gatewayPayment.aggregate({ where: { orderId: o.id, kind: "REFUND", status: { not: "failed" } }, _sum: { amountPaise: true } });
  const maxPaise = Math.max(0, gatewayChargePaise(o) - (earlier._sum.amountPaise ?? 0));
  if (maxPaise <= 0) return { error: "Everything paid online on this order has already been refunded through the gateway." };
  return { gateway, paymentId: ref, cashfreeOrderId: o.cashfreeOrderId, maxPaise };
}

type Sent = { refundId: string; status: string };

async function rzp(path: string, init: { headers?: Record<string, string>; body?: unknown } = {}) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: init.body ? "POST" : "GET",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  return { res, json: (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { description?: string }; items?: { id: string; status?: string; receipt?: string | null }[] } };
}

/** The same receipt always gives the same idempotency key, so Razorpay answers a repeat with the first refund. */
async function razorpayRefund(paymentId: string, amountPaise: number, receipt: string): Promise<Sent> {
  const { res, json: j } = await rzp(`/payments/${encodeURIComponent(paymentId)}/refund`, {
    headers: { "X-Refund-Idempotency": `${paymentId}-${receipt}`.replace(/[^A-Za-z0-9_-]/g, "_") },
    body: { amount: amountPaise, speed: "normal", receipt },
  });
  const why = j.error?.description || `Razorpay refund failed (${res.status})`;
  // A plain 4xx is a refusal. Not these: still in progress (409), too slow (408), or this receipt was already used.
  if (res.status >= 400 && res.status < 500 && ![408, 409].includes(res.status) && !/duplicate|idempoten/i.test(why)) throw new RefundRefused(why);
  if (!res.ok || !j.id) throw new Error(why);
  return { refundId: j.id, status: j.status ?? "pending" };
}

async function findRazorpayRefund(paymentId: string, receipt: string): Promise<Sent | null> {
  const { res, json } = await rzp(`/payments/${encodeURIComponent(paymentId)}/refunds?count=100`);
  if (!res.ok || !Array.isArray(json.items)) throw new Error(`Razorpay refund list failed (${res.status})`);
  const r = json.items.find((x) => x.receipt === receipt && x.status !== "failed");
  return r ? { refundId: r.id, status: r.status ?? "pending" } : null;
}

const sendRefund = (p: { gateway: RefundGateway; paymentId: string; cashfreeOrderId: string | null }, amountPaise: number, receipt: string, note: string): Promise<Sent> =>
  p.gateway === "RAZORPAY" ? razorpayRefund(p.paymentId, amountPaise, receipt)
  : p.gateway === "CASHFREE" ? cashfreeRefund(p.cashfreeOrderId!, amountPaise, receipt, note)
  : Promise.resolve({ refundId: `test_rfnd_${Date.now()}`, status: "processed" });

/** Asks the gateway for a refund we may have sent. Null = it has none; throws when it can't be asked. */
const findRefund = (o: Order, gateway: RefundGateway, paymentId: string, receipt: string): Promise<Sent | null> =>
  gateway === "RAZORPAY" ? findRazorpayRefund(paymentId, receipt)
  : gateway === "CASHFREE" && o.cashfreeOrderId ? findCashfreeRefund(o.cashfreeOrderId, receipt)
  : Promise.resolve(null);

const receiptFor = (number: string, refundedPaise: number, amountPaise: number) => `${number}-R${refundedPaise + amountPaise}`.slice(0, 40);
const lockPrefix = (orderId: string) => `lock_refund_${orderId}_`;
const LOCK_MS = 10 * 60_000;
const rs = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
const BUSY = "A refund for this order is already being sent. Wait a minute and reload the page.";

const recordRefund = (orderId: string, gateway: RefundGateway, amountPaise: number, sent: Sent) =>
  db.gatewayPayment.upsert({
    where: { paymentId: sent.refundId },
    create: { gateway, paymentId: sent.refundId, kind: "REFUND", orderId, amountPaise, status: sent.status.toLowerCase(), capturedAt: new Date() },
    update: {},
  }).catch((e) => console.error("gateway refund record failed", e));

export type GatewayRefundResult = { ok: true; refundId: string; status: string; gateway: RefundGateway } | { ok: false; error: string };

/**
 * Deals with an earlier refund on this order whose outcome isn't known (the gateway timed out, or the server
 * stopped midway): its lock row is still there. The gateway is asked what happened before anything new is sent.
 * Returns the answer to give now, "resend" to repeat that same refund (same receipt, so it can't go twice), or null.
 */
async function settleEarlierRefund(o: Order, amountPaise: number): Promise<GatewayRefundResult | "resend" | null> {
  const locks = await db.gatewayPayment.findMany({ where: { kind: "LOCK", paymentId: { startsWith: lockPrefix(o.id) } } });
  let resend = false;
  for (const l of locks) {
    const old = l.capturedAt.getTime() < Date.now() - LOCK_MS;
    if (l.status === "pending" && !old) return { ok: false, error: BUSY };
    const ref = onlineRef(o);
    const gateway = gatewayOf(ref);
    const refundedThen = Number(l.paymentId.slice(lockPrefix(o.id).length));
    const same = refundedThen === o.refundedPaise; // nothing has been recorded on the order since
    let found: Sent | null = null;
    try {
      if (ref && gateway) found = await findRefund(o, gateway, ref, receiptFor(o.number, refundedThen, l.amountPaise));
    } catch (e) {
      console.error("refund check failed", e);
      return { ok: false, error: `An earlier refund of ${rs(l.amountPaise)} on this order may have gone through, and the gateway can't be reached to check. Try again in a few minutes, or look in the gateway's dashboard.` };
    }
    if (found && gateway) {
      await recordRefund(o.id, gateway, l.amountPaise, found);
      if (same && l.amountPaise !== amountPaise) return { ok: false, error: `An earlier refund of ${rs(l.amountPaise)} (${found.refundId}) did go through. Record that one first: enter ${rs(l.amountPaise)} as the refund amount. It won't be sent again.` };
      await db.gatewayPayment.deleteMany({ where: { id: l.id } });
      if (same) return { ok: true, refundId: found.refundId, status: found.status, gateway };
    } else if (same && l.amountPaise === amountPaise) {
      // Take the lock over; if someone else just did, they are sending it.
      const mine = await db.gatewayPayment.updateMany({ where: { id: l.id, status: l.status, capturedAt: l.capturedAt }, data: { status: "pending", capturedAt: new Date() } });
      if (mine.count !== 1) return { ok: false, error: BUSY };
      resend = true;
    } else if (old) await db.gatewayPayment.deleteMany({ where: { id: l.id } });
    else return { ok: false, error: `An earlier refund of ${rs(l.amountPaise)} on this order is still being checked with the gateway. Try again in 10 minutes, or send the same amount again now (it can't go twice).` };
  }
  return resend ? "resend" : null;
}

/**
 * Sends one refund. A lock row (unique per order and refund state) stops a double click or two staff
 * from sending the same refund twice while the first is still in flight. If the gateway doesn't answer, the lock
 * stays (status "unknown") so the next try first checks whether that refund went through.
 */
export async function refundThroughGateway(o: Order, amountPaise: number, note: string): Promise<GatewayRefundResult> {
  const earlier = await settleEarlierRefund(o, amountPaise);
  if (earlier && earlier !== "resend") return earlier;
  const lockId = `${lockPrefix(o.id)}${o.refundedPaise}`;
  const unlock = () => db.gatewayPayment.deleteMany({ where: { paymentId: lockId } }).catch(() => {});
  const plan = await gatewayRefundPlan(o);
  const problem = "error" in plan ? plan.error
    : amountPaise > plan.maxPaise ? `Only ${rs(plan.maxPaise)} was paid online and is still refundable through the gateway. Refund the rest another way.` : null;
  if (problem || "error" in plan) {
    if (earlier === "resend") await db.gatewayPayment.updateMany({ where: { paymentId: lockId }, data: { status: "unknown" } });
    return { ok: false, error: problem ?? "" };
  }
  if (!earlier) {
    try {
      await db.gatewayPayment.create({ data: { gateway: "LOCK", paymentId: lockId, kind: "LOCK", orderId: o.id, amountPaise, status: "pending", capturedAt: new Date() } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: BUSY };
      throw e;
    }
  }
  const receipt = receiptFor(o.number, o.refundedPaise, amountPaise);
  let sent: Sent | null = null;
  try {
    sent = await sendRefund(plan, amountPaise, receipt, note);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (e instanceof RefundRefused) {
      await unlock();
      return { ok: false, error: `The gateway didn't accept the refund: ${why}. Nothing was refunded.` };
    }
    console.error("gateway refund outcome unknown", o.number, e);
    // No clear answer (timeout, network, gateway error): the money may have moved, so ask before saying anything.
    sent = await findRefund(o, plan.gateway, plan.paymentId, receipt).catch(() => null);
    if (!sent) {
      await db.gatewayPayment.updateMany({ where: { paymentId: lockId }, data: { status: "unknown" } });
      return { ok: false, error: `The gateway didn't confirm the refund (${why}), so it may or may not have gone through. Try the same amount again in a few minutes: the store checks first and can't send it twice. Don't refund it another way until then.` };
    }
  }
  await recordRefund(o.id, plan.gateway, amountPaise, sent);
  await unlock();
  return { ok: true, refundId: sent.refundId, status: sent.status, gateway: plan.gateway };
}
