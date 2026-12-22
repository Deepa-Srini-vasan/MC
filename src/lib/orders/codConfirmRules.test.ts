import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { codFollowupStep, inboundMessages, orderNumbersIn, ordersForReply, replyIntent, signatureOk } from "@/lib/orders/codConfirmRules";

test("replyIntent: clear yes in English, Tamil and Hindi", () => {
  for (const t of ["YES", "yes", "Yes!", " y ", "Ok", "confirm", "Yes NFZ-100018", "yes confirm my order", "हाँ", "ஆம்", "haan", "👍"]) {
    assert.equal(replyIntent(t), "YES", t);
  }
});

test("replyIntent: clear no", () => {
  for (const t of ["NO", "no thanks", "Cancel", "cancel order", "नहीं", "வேண்டாம்", "nahi"]) assert.equal(replyIntent(t), "NO", t);
});

test("replyIntent: anything else is left for staff", () => {
  for (const t of ["", "when will it arrive?", "can you deliver tomorrow", "no problem", "hello", "NFZ-100018"]) assert.equal(replyIntent(t), null, t);
});

test("orderNumbersIn reads order numbers in any case, with or without the dash", () => {
  assert.deepEqual(orderNumbersIn("yes nfz100018 and NFZ-100019, NFZ-100018"), ["NFZ-100018", "NFZ-100019"]);
  assert.deepEqual(orderNumbersIn("yes"), []);
});

test("ordersForReply: named orders only, else all pending (max 5)", () => {
  const pending = ["A", "B", "C", "D", "E", "F"].map((n) => ({ number: `NFZ-1000${n}` }));
  assert.deepEqual(ordersForReply(pending, ["NFZ-1000B"]).map((o) => o.number), ["NFZ-1000B"]);
  assert.equal(ordersForReply(pending, []).length, 5);
  assert.deepEqual(ordersForReply(pending, ["NFZ-999999"]), []);
});

test("signatureOk checks Meta's HMAC-SHA256 header", () => {
  const body = '{"object":"whatsapp_business_account"}';
  const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(signatureOk(body, sig, "s3cret"), true);
  assert.equal(signatureOk(body + " ", sig, "s3cret"), false);
  assert.equal(signatureOk(body, sig, "other"), false);
  assert.equal(signatureOk(body, null, "s3cret"), false);
  assert.equal(signatureOk(body, sig, undefined), false);
});

test("inboundMessages reads text, quick-reply buttons and interactive replies", () => {
  const msgs = inboundMessages({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { messages: [
      { id: "1", from: "919876500001", timestamp: "1797077000", type: "text", text: { body: "YES" } },
      { id: "2", from: "919876500002", type: "button", button: { text: "Confirm" } },
      { id: "3", from: "919876500003", type: "interactive", interactive: { button_reply: { title: "No", id: "no" } } },
      { id: "4", from: "919876500004", type: "image" },
    ] } }] }],
  });
  assert.deepEqual(msgs.map((m) => [m.from, m.text]), [["919876500001", "YES"], ["919876500002", "Confirm"], ["919876500003", "No"]]);
  assert.equal(msgs[0].at.getTime(), 1797077000 * 1000);
  assert.deepEqual(inboundMessages({ object: "page" }), []);
  assert.deepEqual(inboundMessages(null), []);
});

test("codFollowupStep: remind once, then cancel", () => {
  const s = { codReminderHours: 24, codAutoCancelHours: 48 };
  assert.equal(codFollowupStep(10, false, s), null);
  assert.equal(codFollowupStep(25, false, s), "remind");
  assert.equal(codFollowupStep(30, true, s), null);
  assert.equal(codFollowupStep(48, true, s), "cancel");
  assert.equal(codFollowupStep(60, false, s), "cancel");
  assert.equal(codFollowupStep(500, false, { codReminderHours: 24, codAutoCancelHours: 0 }), "remind");
  assert.equal(codFollowupStep(500, true, { codReminderHours: 0, codAutoCancelHours: 0 }), null);
  // A reminder set at or after the cancel time is never sent.
  assert.equal(codFollowupStep(50, false, { codReminderHours: 72, codAutoCancelHours: 48 }), "cancel");
});
