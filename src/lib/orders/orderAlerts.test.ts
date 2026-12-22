import { test } from "node:test";
import assert from "node:assert/strict";
import { alertPhone, newOrderAlertText, parseAlertRecipients, storedRecipients } from "@/lib/orders/orderAlertRules";

test("phones: +91, leading 0 and spaces are accepted; duplicates dropped", () => {
  assert.equal(alertPhone("+91 98765 43210"), "9876543210");
  assert.equal(alertPhone("098765 43210"), "9876543210");
  assert.equal(alertPhone("12345"), null);
  const r = parseAlertRecipients("+91 98765 43210\n9876543210, 9123456789", "Orders@Example.com\norders@example.com");
  assert.deepEqual(r, { phones: ["9876543210", "9123456789"], emails: ["orders@example.com"] });
});

test("bad entries are named in the error", () => {
  assert.deepEqual(parseAlertRecipients("98765", ""), { error: "“98765” isn't a 10-digit Indian mobile number." });
  assert.deepEqual(parseAlertRecipients("", "not-an-email"), { error: "“not-an-email” doesn't look like an email address." });
});

test("at most 5 of each", () => {
  const six = ["9000000001", "9000000002", "9000000003", "9000000004", "9000000005", "9000000006"].join("\n");
  assert.deepEqual(parseAlertRecipients(six, ""), { error: "Add up to 5 WhatsApp numbers." });
});

test("stored values skip junk instead of failing", () => {
  assert.deepEqual(storedRecipients("9876543210\nbad", "a@b.co\nnope"), { phones: ["9876543210"], emails: ["a@b.co"] });
});

test("alert text: amount, payment, items, town and link; no phone or street", () => {
  const text = newOrderAlertText(
    { number: "NFZ-100020", totalPaise: 123450, paymentMethod: "ONLINE", paymentStatus: "PAID", itemCount: 3, shipName: "Priya", shipCity: "Erode", shipState: "Tamil Nadu", isBusiness: false, isLocal: false },
    "https://example.com/admin/orders/abc",
  );
  assert.equal(text, "New order NFZ-100020: ₹1,234.50 · Paid · 3 items · Priya, Erode, Tamil Nadu. Open: https://example.com/admin/orders/abc");
});

test("business and local orders are labelled", () => {
  const text = newOrderAlertText(
    { number: "NFZ-1", totalPaise: 50000, paymentMethod: "COD", paymentStatus: "COD_DUE", itemCount: 1, shipName: "A", shipCity: "B", shipState: "C", isBusiness: true, isLocal: true },
    "u",
  );
  assert.equal(text, "New business order NFZ-1: ₹500 · Cash on delivery · 1 item · A, B, C · Local delivery. Open: u");
});
