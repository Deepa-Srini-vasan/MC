import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { customerNote } from "@/lib/orders/customerNotes";

/** Who may see what: guest prices, invoices, old staff sign-ins and order notes. Uses a throwaway SQLite database. */
const dir = mkdtempSync(path.join(tmpdir(), "nfz-privacy-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;
let db: typeof import("@/lib/core/db")["db"];

before(async () => {
  execSync("npx prisma db push --skip-generate", { stdio: "pipe", env: process.env });
  db = (await import("@/lib/core/db")).db;
});
after(async () => {
  await db?.$disconnect();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("a guest's price never carries the typed number's wallet or points; the owner's does", async () => {
  const { quoteCart } = await import("@/lib/catalog/pricing");
  const u = await db.user.create({ data: { phone: "9000000081" } });
  await db.walletEntry.create({ data: { userId: u.id, type: "ADJUST", amountPaise: 12300 } });
  await db.loyaltyEntry.create({ data: { userId: u.id, type: "ADJUST", points: 77 } });
  const lines = [{ variantId: "gone", qty: 1 }];
  const opts = { paymentMethod: "ONLINE" as const, codAllowedForPincode: true, userId: u.id };
  const guest = await quoteCart(lines, { ...opts, guest: true });
  assert.ok(guest.problems.length > 0); // the answer /api/orders sends back with the whole quote
  assert.deepEqual([guest.wallet?.balance, guest.points.balance, guest.points.maxRedeemable], [0, 0, 0]);
  const own = await quoteCart(lines, opts);
  assert.deepEqual([own.wallet?.balance, own.points.balance], [12300, 77]);
});

test("invoices: order staff see any, everyone else only their own or their business's", async () => {
  const { invoiceOrderFor } = await import("@/lib/orders/invoiceOrder");
  const mk = (phone: string) => db.user.create({ data: { phone } });
  const [owner, other] = [await mk("9000000082"), await mk("9000000083")];
  await db.order.create({
    data: {
      number: "NFZ-P1", userId: owner.id, status: "CONFIRMED", paymentMethod: "ONLINE", paymentStatus: "PAID", shipName: "A", shipPhone: "9000000082",
      shipLine1: "1 St", shipCity: "Chennai", shipState: "Tamil Nadu", shipPincode: "600001", subtotalPaise: 100, totalPaise: 100, taxPaise: 0,
    },
  });
  assert.ok(await invoiceOrderFor("NFZ-P1", { uid: owner.id, staff: false }));
  assert.ok(await invoiceOrderFor("NFZ-P1", { uid: other.id, staff: true }));
  assert.equal(await invoiceOrderFor("NFZ-P1", { uid: other.id, staff: false }), null);
});

test("staff sign-ins stop counting when switched off, revoked or from before a password change", async () => {
  const { staffSignInOk } = await import("@/lib/auth/auth");
  const user = { id: "u", staffActive: true, passwordChangedAt: new Date(1_000_000_000) };
  const live = { userId: "u", revokedAt: null };
  assert.equal(staffSignInOk(user, 1_000_100, live), true);
  assert.equal(staffSignInOk(user, 1_000_100, undefined), true);
  assert.equal(staffSignInOk({ ...user, staffActive: false }, 1_000_100, live), false);
  assert.equal(staffSignInOk(user, 999_000, live), false);
  assert.equal(staffSignInOk(user, 1_000_100, { ...live, revokedAt: new Date() }), false);
  assert.equal(staffSignInOk(user, 1_000_100, { ...live, userId: "x" }), false);
  assert.equal(staffSignInOk(user, 1_000_100, null), false);
});

test("customers only read order notes written for them", () => {
  assert.equal(customerNote("Payment not completed within 30 minutes"), "Payment not completed within 30 minutes");
  for (const n of ["Possible duplicate of NFZ-100002 (same customer)", "Tag added: Fraud", "Shipping details changed. Was: 1 Old St", "Extra payment pay_1 received", "Refund completed · Packaging used: box", null]) assert.equal(customerNote(n), null);
});
