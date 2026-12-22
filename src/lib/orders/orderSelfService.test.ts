/**
 * Customer self-service rules (cancel / change delivery address before packing).
 * Run: npx tsx --test src/lib/orders/orderSelfService.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CANCEL_REASONS, SELF_SERVICE_STATUSES, addressChangeBlock, addressRefusal, cancelBlock, isCancelReason, refundOnCancel, sameState,
} from "@/lib/orders/orderSelfServiceRules";

const retail = (status: string, extra: Record<string, unknown> = {}) => ({ status, paymentMethod: "ONLINE", paymentStatus: "PAID", channel: "RETAIL", ...extra });

test("cancel is allowed only before packing", () => {
  for (const s of SELF_SERVICE_STATUSES) assert.equal(cancelBlock(retail(s), true), null, s);
  assert.equal(cancelBlock(retail("PACKED"), true), "PACKED");
  assert.equal(cancelBlock(retail("SHIPPED"), true), "PACKED");
  for (const s of ["DELIVERED", "CANCELLED", "REFUNDED", "RTO", "RETURN_REQUESTED"]) assert.equal(cancelBlock(retail(s), true), "CLOSED", s);
});

test("setting off, business and credit orders are refused", () => {
  assert.equal(cancelBlock(retail("CONFIRMED"), false), "OFF");
  assert.equal(cancelBlock(retail("CONFIRMED", { paymentMethod: "CREDIT", paymentStatus: "CREDIT_DUE" }), true), "BUSINESS");
  assert.equal(cancelBlock(retail("PENDING_PAYMENT", { channel: "B2B", paymentMethod: "BANK_TRANSFER", paymentStatus: "PENDING" }), true), "BUSINESS");
  assert.equal(addressChangeBlock(retail("CONFIRMED"), false), "OFF");
});

test("address change also stops once a courier is booked", () => {
  assert.equal(addressChangeBlock(retail("CONFIRMED"), true), null);
  assert.equal(addressChangeBlock(retail("CONFIRMED", { awb: "AWB123" }), true), "SHIPMENT");
  assert.equal(addressChangeBlock(retail("CONFIRMED", { shipmentId: "SR-1" }), true), "SHIPMENT");
  assert.equal(addressChangeBlock(retail("PACKED"), true), "PACKED");
});

test("reasons", () => {
  assert.equal(CANCEL_REASONS.length, 5);
  assert.ok(isCancelReason("MISTAKE"));
  assert.ok(!isCancelReason("UNPAID"), "the automatic reason is not a customer choice");
  assert.ok(!isCancelReason(""));
});

const money = (extra: Record<string, unknown>) => ({
  paymentMethod: "ONLINE", paymentStatus: "PAID", totalPaise: 54900, amountPaidPaise: 0, walletPaise: 0, refundedPaise: 0, codAdvancePaise: 0, codAdvancePaid: false, ...extra,
});

test("refund amount on cancel", () => {
  // Paid online in full.
  assert.deepEqual(refundOnCancel(money({})), { totalPaise: 54900, walletPartPaise: 0, originalPaise: 54900 });
  // Paid online with ₹100 from the wallet: everything comes back, ₹100 of it always to the wallet.
  assert.deepEqual(refundOnCancel(money({ walletPaise: 10000, amountPaidPaise: 10000 })), { totalPaise: 54900, walletPartPaise: 10000, originalPaise: 44900 });
  // Paid in full from the wallet: nothing to choose.
  assert.deepEqual(refundOnCancel(money({ paymentMethod: "WALLET", walletPaise: 54900, amountPaidPaise: 54900 })), { totalPaise: 54900, walletPartPaise: 54900, originalPaise: 0 });
  // Partial COD with the ₹99 advance paid: only the advance comes back.
  assert.deepEqual(
    refundOnCancel(money({ paymentMethod: "COD", paymentStatus: "COD_DUE", codAdvancePaise: 9900, codAdvancePaid: true, amountPaidPaise: 9900 })),
    { totalPaise: 9900, walletPartPaise: 0, originalPaise: 9900 },
  );
  // Plain COD, unpaid online order, unpaid advance: nothing received.
  assert.equal(refundOnCancel(money({ paymentMethod: "COD", paymentStatus: "COD_DUE" })).totalPaise, 0);
  assert.equal(refundOnCancel(money({ paymentStatus: "PENDING" })).totalPaise, 0);
  assert.equal(refundOnCancel(money({ paymentMethod: "COD", paymentStatus: "ADVANCE_DUE", codAdvancePaise: 9900 })).totalPaise, 0);
  // Wallet part of an unpaid order goes back as SPEND_REVERSAL, not as a refund.
  assert.equal(refundOnCancel(money({ paymentStatus: "PENDING", walletPaise: 5000, amountPaidPaise: 5000 })).totalPaise, 0);
  // Already refunded: nothing left (never twice).
  assert.equal(refundOnCancel(money({ refundedPaise: 54900 })).totalPaise, 0);
});

test("new delivery address rules", () => {
  const order = { shipState: "Tamil Nadu", shippingPaise: 6000, paymentMethod: "COD" };
  const ok = { serviceable: true, codAllowed: true };
  assert.ok(sameState("Tamil Nadu", " tamil nadu "));
  assert.equal(addressRefusal(order, { state: "Tamil Nadu" }, ok, 6000), null);
  assert.equal(addressRefusal(order, { state: "Kerala" }, ok, 6000), "STATE", "different state changes CGST+SGST to IGST");
  assert.equal(addressRefusal(order, { state: "Tamil Nadu" }, { serviceable: false, codAllowed: false }, 6000), "PINCODE");
  assert.equal(addressRefusal(order, { state: "Tamil Nadu" }, { serviceable: true, codAllowed: false }, 6000), "COD");
  assert.equal(addressRefusal({ ...order, paymentMethod: "ONLINE" }, { state: "Tamil Nadu" }, { serviceable: true, codAllowed: false }, 6000), null);
  assert.equal(addressRefusal(order, { state: "Tamil Nadu" }, ok, 0), "CHARGE");
});
