/**
 * Privacy rights rules (deletion eligibility, due dates, re-check window, public form).
 * Run: npx tsx --test src/lib/core/privacyRules.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anonymisedOrderFields, anonymisedUserFields, blockText, checkPublicRequest, deletedPhone, deletionBlocks, deletionDate,
  isDeletedPhone, isDeletionDue, isOpenOrder, isSessionFresh, requestDueDate, requestNumber, type DeletionFacts,
} from "@/lib/core/privacyRules";

const now = new Date("2026-12-03T10:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);
const order = (over: Partial<DeletionFacts["orders"][number]> = {}): DeletionFacts["orders"][number] => ({
  number: "NFZ-1", status: "DELIVERED", paymentStatus: "PAID", channel: "RETAIL", totalPaise: 50000, amountPaidPaise: 0, createdAt: hoursAgo(500), ...over,
});
const facts = (over: Partial<DeletionFacts> = {}): DeletionFacts => ({
  role: "CUSTOMER", deletedAt: null, orders: [order()], returns: [], subscriptions: [], isBusinessOwner: false, isBusinessMember: false, walletPaise: 0, ...over,
});
const codes = (f: DeletionFacts, waived = 0) => deletionBlocks(f, { now, walletWaivedPaise: waived }).map((b) => b.code);

test("a customer with only finished orders can be deleted", () => {
  assert.deepEqual(codes(facts({ orders: [order(), order({ status: "CANCELLED" }), order({ status: "REFUNDED" }), order({ status: "RTO" })] })), []);
  assert.deepEqual(codes(facts({ orders: [] })), []);
});

test("open orders block deletion; old abandoned unpaid attempts don't", () => {
  for (const status of ["CONFIRMED", "PACKED", "SHIPPED", "COD_CONFIRM", "RETURN_REQUESTED"]) {
    const b = deletionBlocks(facts({ orders: [order({ number: "NFZ-9", status })] }), { now });
    assert.equal(b[0]?.code, "OPEN_ORDER", status);
    assert.deepEqual(b[0]?.numbers, ["NFZ-9"]);
  }
  // Fresh unpaid attempt: still open (the customer may be paying right now)
  assert.equal(isOpenOrder(order({ status: "PENDING_PAYMENT", paymentStatus: "PENDING", createdAt: hoursAgo(2) }), now), true);
  // Abandoned for 3 days with nothing paid: not open
  assert.equal(isOpenOrder(order({ status: "PENDING_PAYMENT", paymentStatus: "PENDING", createdAt: hoursAgo(72) }), now), false);
  // Partial-COD advance paid: still open however old
  assert.equal(isOpenOrder(order({ status: "PENDING_PAYMENT", paymentStatus: "PENDING", amountPaidPaise: 9900, createdAt: hoursAgo(72) }), now), true);
});

test("refund owed, open return, live subscription and business accounts block deletion", () => {
  assert.deepEqual(codes(facts({ orders: [order({ status: "CANCELLED", paymentStatus: "REFUND_PENDING" })] })), ["REFUND_DUE"]);
  assert.deepEqual(codes(facts({ returns: [{ number: "RET-1", status: "PICKUP_SCHEDULED" }, { number: "RET-2", status: "CLOSED" }] })), ["OPEN_RETURN"]);
  for (const status of ["ACTIVE", "PAUSED", "PAYMENT_ISSUE"]) assert.deepEqual(codes(facts({ subscriptions: [{ id: "s", status }] })), ["ACTIVE_SUBSCRIPTION"], status);
  assert.deepEqual(codes(facts({ subscriptions: [{ id: "s", status: "CANCELLED" }] })), []);
  assert.deepEqual(codes(facts({ isBusinessOwner: true })), ["BUSINESS"]);
  assert.deepEqual(codes(facts({ isBusinessMember: true })), ["BUSINESS"]);
  const credit = deletionBlocks(facts({ orders: [order({ channel: "B2B", status: "DELIVERED", paymentStatus: "PENDING", totalPaise: 100000, amountPaidPaise: 40000 })] }), { now });
  assert.equal(credit[0]?.code, "UNPAID_CREDIT");
  assert.equal(credit[0]?.amountPaise, 60000);
});

test("wallet balance blocks unless the customer gave up at least the current balance", () => {
  assert.deepEqual(codes(facts({ walletPaise: 12345 })), ["WALLET"]);
  assert.deepEqual(codes(facts({ walletPaise: 12345 }), 10000), ["WALLET"]); // balance grew after they agreed
  assert.deepEqual(codes(facts({ walletPaise: 12345 }), 12345), []);
  assert.match(blockText(deletionBlocks(facts({ walletPaise: 12345 }), { now })[0]), /₹123\.45/);
});

test("already deleted and staff accounts", () => {
  assert.deepEqual(codes(facts({ deletedAt: now, walletPaise: 500 })), ["ALREADY_DELETED"]);
  assert.deepEqual(codes(facts({ role: "ADMIN" })), ["NOT_CUSTOMER"]);
});

test("due dates and deletion dates", () => {
  const created = new Date("2026-12-01T05:00:00Z");
  assert.equal(requestDueDate(created, 30).toISOString(), "2026-12-31T05:00:00.000Z");
  assert.equal(requestDueDate(created, 0).toISOString(), "2026-12-02T05:00:00.000Z"); // at least a day
  assert.equal(deletionDate(created, 7).toISOString(), "2026-12-08T05:00:00.000Z");
  assert.equal(deletionDate(created, 0).toISOString(), created.toISOString());
  assert.equal(deletionDate(created, Number.NaN).toISOString(), "2026-12-08T05:00:00.000Z");
  const r = { type: "DELETION", status: "SCHEDULED", scheduledFor: new Date("2026-12-08T05:00:00Z") };
  assert.equal(isDeletionDue(r, new Date("2026-12-08T04:59:59Z")), false);
  assert.equal(isDeletionDue(r, new Date("2026-12-08T05:00:00Z")), true);
  assert.equal(isDeletionDue({ ...r, status: "CANCELLED" }, new Date("2027-01-01")), false);
  assert.equal(isDeletionDue({ ...r, type: "EXPORT" }, new Date("2027-01-01")), false);
});

test("fresh sign-in window is 15 minutes", () => {
  const sec = now.getTime() / 1000;
  assert.equal(isSessionFresh(sec - 60, now), true);
  assert.equal(isSessionFresh(sec - 15 * 60, now), true);
  assert.equal(isSessionFresh(sec - 15 * 60 - 1, now), false);
  assert.equal(isSessionFresh(0, now), false);
});

test("deleted phone placeholder and request numbers", () => {
  const p = deletedPhone("a1b2c3");
  assert.equal(p, "deleted:a1b2c3");
  assert.equal(isDeletedPhone(p), true);
  assert.equal(isDeletedPhone("9876543210"), false);
  assert.doesNotMatch(p, /^[6-9]\d{9}$/); // never a valid mobile, so nothing can be sent to it
  const n = requestNumber(new Uint8Array([0, 1, 2, 3, 31, 255]));
  assert.match(n, /^PR-[2-9A-HJ-NP-Z]{6}$/);
  assert.throws(() => requestNumber(new Uint8Array(3)));
});

test("anonymised user keeps nothing personal and turns marketing off", () => {
  const u = anonymisedUserFields("deleted:x", now);
  for (const k of ["name", "email", "altPhone", "birthday", "gender", "avatarFile", "referralCode", "adminNote", "emergencyPhone"] as const) assert.equal(u[k], null, k);
  assert.equal(u.dietPrefs, "");
  assert.equal(u.kidsAges, "");
  assert.equal(u.marketingOptOut, true);
  assert.equal(u.deletedAt, now);
  const o = anonymisedOrderFields(now);
  assert.equal(o.customerDeletedAt, now);
  assert.equal(o.giftMessage, null);
  assert.ok(!("shipPhone" in o) && !("shipName" in o), "invoice snapshot stays as issued");
});

test("public request form: honeypot, contact and validation", () => {
  const norm = (s: string) => (/^[6-9]\d{9}$/.test(s.replace(/\D/g, "").slice(-10)) ? s.replace(/\D/g, "").slice(-10) : null);
  const base = { type: "GRIEVANCE", name: " Asha  K ", phone: "", email: "", message: "Please tell me what data you hold about me." };
  assert.deepEqual(checkPublicRequest({ ...base, website: "http://spam" }, norm), { ok: false, bot: true });
  assert.equal((checkPublicRequest(base, norm) as { error: string }).error, "contact");
  assert.equal((checkPublicRequest({ ...base, type: "DELETION", email: "a@b.in" }, norm) as { error: string }).error, "type");
  assert.equal((checkPublicRequest({ ...base, phone: "12345" }, norm) as { error: string }).error, "phone");
  assert.equal((checkPublicRequest({ ...base, email: "nope" }, norm) as { error: string }).error, "email");
  assert.equal((checkPublicRequest({ ...base, email: "a@b.in", message: "short" }, norm) as { error: string }).error, "message");
  const ok = checkPublicRequest({ ...base, phone: "+91 98765 43210", email: "A@B.IN" }, norm);
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.name, "Asha K");
    assert.equal(ok.phone, "9876543210");
    assert.equal(ok.email, "a@b.in");
  }
});
