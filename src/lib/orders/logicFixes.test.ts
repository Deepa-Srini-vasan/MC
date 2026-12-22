import { test } from "node:test";
import assert from "node:assert/strict";
import { refundFor } from "@/lib/orders/returns";
import { orderBalance } from "@/lib/b2b/b2b";
import { statementCsv } from "@/lib/b2b/b2bStatement";

const item = (id: string, variantId: string, qty: number, unitPaise: number) =>
  ({ id, variantId, qty, unitPaise, linePaise: qty * unitPaise, productName: id, variantLabel: "500 g" });

test("return refund: an offer on one pack comes off that pack only", () => {
  // ₹100 off pack A only (offer); no other discount. Returning pack B refunds its full price.
  const order = {
    subtotalPaise: 50000, discountPaise: 10000, pointsValuePaise: 0, pointsRedeemed: 0, shippingPaise: 0,
    offerDiscountPaise: 10000, offersApplied: JSON.stringify([{ id: "o1", name: "A deal", discountPaise: 10000, lines: { vA: 10000 } }]),
    items: [item("a", "vA", 1, 30000), item("b", "vB", 1, 20000)],
  };
  assert.equal(refundFor(order, [{ orderItemId: "b", qty: 1 }], "CHANGED_MIND_NONE").refundPaise, 20000);
  assert.equal(refundFor(order, [{ orderItemId: "a", qty: 1 }], "CHANGED_MIND_NONE").refundPaise, 20000);
});

test("return refund: a coupon is shared in proportion, never more than was paid", () => {
  const order = {
    subtotalPaise: 40000, discountPaise: 4000, pointsValuePaise: 0, pointsRedeemed: 0, shippingPaise: 0,
    items: [item("a", "vA", 2, 10000), item("b", "vB", 1, 20000)],
  };
  const one = refundFor(order, [{ orderItemId: "a", qty: 1 }], "X");
  assert.equal(one.refundPaise, 9000);
  const all = refundFor(order, [{ orderItemId: "a", qty: 2 }, { orderItemId: "b", qty: 1 }], "X");
  assert.equal(all.refundPaise, 36000);
});

test("B2B balance: credit notes reduce what is owed", () => {
  assert.equal(orderBalance({ totalPaise: 100000, amountPaidPaise: 30000 }), 70000);
  assert.equal(orderBalance({ totalPaise: 100000, amountPaidPaise: 30000, creditNotes: [{ totalPaise: 20000 }] }), 50000);
  assert.equal(orderBalance({ totalPaise: 100000, amountPaidPaise: 90000, creditNotes: [{ totalPaise: 20000 }] }), 0);
});

test("statement: online payments, credit notes and refunds are shown", () => {
  const d = (s: string) => new Date(`${s}T10:00:00Z`);
  const csv = statementCsv(
    [
      { number: "NFZ-1", createdAt: d("2026-11-01"), poNumber: null, status: "DELIVERED", totalPaise: 100000, dueDate: null, otherPaidPaise: 100000 },
      { number: "NFZ-2", createdAt: d("2026-11-05"), poNumber: null, status: "DELIVERED", totalPaise: 50000, dueDate: null, creditNotes: [{ number: "CN-1", createdAt: d("2026-11-09"), totalPaise: 10000 }] },
    ],
    [],
    { name: "Shop", gstin: "29ABCDE1234F1Z5" },
  );
  assert.match(csv, /Paid online/);
  assert.match(csv, /Credit note,NFZ-2/);
  assert.match(csv, /Closing balance,,,400\.00/);
});
