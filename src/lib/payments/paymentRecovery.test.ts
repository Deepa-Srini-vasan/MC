import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Late, repeated and unanswered payments, run against a throwaway SQLite database with fake gateways:
 * money that arrives must always end up on an order or be flagged for refund, and a refund is never sent twice.
 */
const dir = mkdtempSync(path.join(tmpdir(), "nfz-pay-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;
Object.assign(process.env, { CASHFREE_APP_ID: "test", CASHFREE_SECRET_KEY: "test", CASHFREE_ENV: "", RAZORPAY_KEY_ID: "test", RAZORPAY_KEY_SECRET: "test", RESEND_API_KEY: "", WHATSAPP_TOKEN: "", MSG91_AUTH_KEY: "" });

type Mods = {
  db: typeof import("@/lib/core/db")["db"];
  orders: typeof import("@/lib/orders/orders");
  cashfree: typeof import("@/lib/payments/cashfree");
  refunds: typeof import("@/lib/payments/gatewayRefunds");
  seq: typeof import("@/lib/core/sequence");
};
let m: Mods;
const realFetch = globalThis.fetch;

/** Fake gateways. `sent` holds the refunds that really happened. */
const gw = { cfPaid: {} as Record<string, { id: string; rupees: number }>, sent: [] as { id: string; receipt: string; amount: number }[], refund: "ok" as "ok" | "lost-reply" | "lost-request" | "refused", listDown: false, posts: 0 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const timeout = () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); };

async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  const cfPay = /\/pg\/orders\/([^/]+)\/payments$/.exec(url);
  if (cfPay) {
    const p = gw.cfPaid[cfPay[1]];
    return json(p ? [{ cf_payment_id: p.id, payment_status: "SUCCESS", payment_amount: p.rupees, payment_group: "upi" }] : []);
  }
  const rzpPost = /razorpay\.com\/v1\/payments\/[^/]+\/refund$/.test(url);
  const cfPost = /\/pg\/orders\/[^/]+\/refunds$/.test(url) && init?.method === "POST";
  if (rzpPost || cfPost) {
    gw.posts++;
    if (gw.refund === "refused") return json({ error: { description: "Not enough balance" }, message: "Not enough balance" }, 400);
    if (gw.refund === "lost-request") return timeout();
    const receipt: string = rzpPost ? body.receipt : body.refund_id;
    let r = gw.sent.find((x) => x.receipt === receipt);
    if (!r) gw.sent.push((r = { id: `${rzpPost ? "rfnd_" : ""}${gw.sent.length + 1}`, receipt, amount: rzpPost ? body.amount : Math.round(body.refund_amount * 100) }));
    if (gw.refund === "lost-reply") return timeout();
    return json(rzpPost ? { id: r.id, status: "processed" } : { cf_refund_id: r.id, refund_status: "SUCCESS" });
  }
  if (/razorpay\.com\/v1\/payments\/[^/]+\/refunds/.test(url)) return gw.listDown ? timeout() : json({ items: gw.sent.map((r) => ({ id: r.id, receipt: r.receipt, status: "processed" })) });
  const cfGet = /\/pg\/orders\/[^/]+\/refunds\/([^/]+)$/.exec(url);
  if (cfGet) {
    if (gw.listDown) return timeout();
    const r = gw.sent.find((x) => x.receipt === cfGet[1]);
    return r ? json({ cf_refund_id: r.id, refund_status: "SUCCESS" }) : json({ message: "not found" }, 404);
  }
  throw new Error(`unexpected call to ${url}`);
}

let n = 0;
async function makeOrder(over: Record<string, unknown> = {}) {
  const user = await m.db.user.upsert({ where: { phone: "9000000099" }, update: {}, create: { phone: "9000000099" } });
  return m.db.order.create({
    data: {
      number: `NFZ-T${100000 + ++n}`, userId: user.id, status: "PENDING_PAYMENT", paymentMethod: "ONLINE", paymentStatus: "PENDING",
      shipName: "Test", shipPhone: "9000000099", shipLine1: "1 Test St", shipCity: "Chennai", shipState: "Tamil Nadu", shipPincode: "600001",
      subtotalPaise: 50000, totalPaise: 50000, taxPaise: 0, ...over,
    },
  });
}
const get = (id: string) => m.db.order.findUniqueOrThrow({ where: { id }, include: { events: true } });
const cancelled = { status: "CANCELLED", paymentStatus: "FAILED" };

before(async () => {
  execSync("npx prisma db push --skip-generate", { stdio: "pipe", env: process.env });
  m = {
    db: (await import("@/lib/core/db")).db, orders: await import("@/lib/orders/orders"), cashfree: await import("@/lib/payments/cashfree"),
    refunds: await import("@/lib/payments/gatewayRefunds"), seq: await import("@/lib/core/sequence"),
  };
  globalThis.fetch = fakeFetch as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await m?.db.$disconnect();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
beforeEach(() => { Object.assign(gw, { cfPaid: {}, sent: [], refund: "ok", listDown: false, posts: 0 }); });

test("Cashfree: a payment on an earlier session still confirms the order", async () => {
  const o = await makeOrder();
  const first = `${o.number}-cfaaaaaa`;
  await m.db.order.update({ where: { id: o.id }, data: { cashfreeOrderId: `${o.number}-cfbbbbbb` } });
  gw.cfPaid[first] = { id: "11", rupees: 500 };
  assert.equal((await m.cashfree.confirmCashfreeOrder(first)).ok, true);
  const a = await get(o.id);
  assert.deepEqual([a.status, a.paymentStatus, a.paymentRef, a.cashfreeOrderId], ["CONFIRMED", "PAID", "cf_11", first]);
});

test("Cashfree: a payment after the order expired is flagged for refund once, and can be refunded", async () => {
  const id = `NFZ-T${100000 + n + 1}-cfcccccc`;
  const o = await makeOrder({ ...cancelled, cashfreeOrderId: id });
  gw.cfPaid[id] = { id: "12", rupees: 500 };
  await m.cashfree.confirmCashfreeOrder(id);
  await m.cashfree.confirmCashfreeOrder(id);
  const a = await get(o.id);
  assert.deepEqual([a.status, a.paymentStatus, a.paymentRef], ["CANCELLED", "REFUND_PENDING", "cf_12"]);
  assert.equal(a.events.length, 1);
  assert.equal(await m.db.gatewayPayment.count({ where: { paymentId: "cf_12", kind: "PAYMENT" } }), 1);
  assert.equal((await m.refunds.refundThroughGateway(a, 50000, "x")).ok, true);
  assert.deepEqual(gw.sent.map((r) => r.amount), [50000]);
});

test("late partial-COD advance is flagged, and only the advance is owed", async () => {
  const { refundable } = await import("@/app/admin/(panel)/orders/helpers");
  const o = await makeOrder({ ...cancelled, paymentMethod: "COD", codAdvancePaise: 10000 });
  await m.orders.markPaid(o.id, "pay_adv1");
  await m.orders.markPaid(o.id, "pay_adv1");
  const a = await get(o.id);
  assert.deepEqual([a.paymentStatus, a.codAdvancePaid, a.codAdvanceRef, refundable(a)], ["REFUND_PENDING", true, "pay_adv1", 10000]);
});

test("late payment on an order part-paid from the wallet: only the online part is owed", async () => {
  const { refundable } = await import("@/app/admin/(panel)/orders/helpers");
  const o = await makeOrder({ ...cancelled, walletPaise: 20000 });
  await m.db.walletEntry.create({ data: { userId: o.userId, orderId: o.id, type: "SPEND_REVERSAL", amountPaise: 20000 } });
  await m.orders.markPaid(o.id, "pay_wal1");
  assert.equal(refundable(await get(o.id)), 30000);
});

test("a second payment on a paid order is written down once, and the order is unchanged", async () => {
  const o = await makeOrder({ status: "CONFIRMED", paymentStatus: "PAID", paymentRef: "pay_one" });
  for (const ref of ["pay_one", "pay_two", "pay_two"]) await m.orders.markPaid(o.id, ref);
  const a = await get(o.id);
  assert.deepEqual([a.status, a.paymentStatus, a.paymentRef], ["CONFIRMED", "PAID", "pay_one"]);
  assert.equal(a.events.filter((e) => e.note?.includes("pay_two")).length, 1);
});

for (const [name, ref, cf] of [["Razorpay", "pay_r", null], ["Cashfree", "cf_r", "cf-order"]] as const) {
  const paid = (k: string) => makeOrder({ status: "CONFIRMED", paymentStatus: "PAID", paymentRef: `${ref}${k}`, cashfreeOrderId: cf });

  test(`${name}: the reply is lost but the refund is found, so it is reported as sent`, async () => {
    const o = await paid("1");
    gw.refund = "lost-reply";
    assert.equal((await m.refunds.refundThroughGateway(o, 10000, "x")).ok, true);
    assert.equal(gw.sent.length, 1);
    assert.equal(await m.db.gatewayPayment.count({ where: { orderId: o.id, kind: "LOCK" } }), 0);
  });

  test(`${name}: outcome unknown, then a retry finds the first refund and sends nothing new`, async () => {
    const o = await paid("2");
    Object.assign(gw, { refund: "lost-reply", listDown: true });
    const r1 = await m.refunds.refundThroughGateway(o, 10000, "x");
    assert.equal(r1.ok, false);
    assert.ok(!r1.ok && !/Nothing was refunded/.test(r1.error) && /may or may not/.test(r1.error));
    Object.assign(gw, { refund: "ok", listDown: false });
    const other = await m.refunds.refundThroughGateway(o, 5000, "x");
    assert.ok(!other.ok && /did go through/.test(other.error)); // a different amount can't slip past it
    assert.equal((await m.refunds.refundThroughGateway(o, 10000, "x")).ok, true);
    assert.equal(gw.sent.length, 1);
    assert.equal(gw.posts, 1);
  });

  test(`${name}: the request never arrived, so a retry sends it once`, async () => {
    const o = await paid("3");
    gw.refund = "lost-request";
    assert.equal((await m.refunds.refundThroughGateway(o, 10000, "x")).ok, false);
    gw.refund = "ok";
    assert.equal((await m.refunds.refundThroughGateway(o, 10000, "x")).ok, true);
    assert.equal(gw.sent.length, 1);
  });

  test(`${name}: a clear refusal says nothing was refunded and can be tried again at once`, async () => {
    const o = await paid("4");
    gw.refund = "refused";
    const r = await m.refunds.refundThroughGateway(o, 10000, "x");
    assert.ok(!r.ok && /Nothing was refunded/.test(r.error));
    gw.refund = "ok";
    assert.equal((await m.refunds.refundThroughGateway(o, 5000, "x")).ok, true);
  });
}

test("numbers are unique and in order, and continue from the saved counter", async () => {
  await m.db.setting.create({ data: { key: "orderSeq", value: "100041" } });
  const got: string[] = [];
  for (let i = 0; i < 5; i++) got.push(await m.db.$transaction((tx) => m.orders.nextOrderNumber(tx)));
  assert.deepEqual(got, ["NFZ-100042", "NFZ-100043", "NFZ-100044", "NFZ-100045", "NFZ-100046"]);
  assert.equal(await m.db.$transaction((tx) => m.seq.nextInSequence(tx, "newSeq", 0)), 1);
});
