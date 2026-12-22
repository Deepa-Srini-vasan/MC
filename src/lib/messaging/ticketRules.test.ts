import { test } from "node:test";
import assert from "node:assert/strict";
import { guessCategory, isOverdue, orderNumberIn, replyDueAt, ticketRef } from "@/lib/messaging/ticketRules";

test("reply targets by priority", () => {
  const at = new Date("2026-12-15T10:00:00Z");
  const t = { status: "OPEN", awaitingReply: true, lastMessageAt: at, priority: "HIGH" };
  assert.equal(replyDueAt(t)?.toISOString(), "2026-12-15T14:00:00.000Z");
  assert.equal(isOverdue(t, new Date("2026-12-15T13:59:00Z")), false);
  assert.equal(isOverdue(t, new Date("2026-12-15T14:01:00Z")), true);
  assert.equal(replyDueAt({ ...t, awaitingReply: false }), null);
  assert.equal(replyDueAt({ ...t, status: "CLOSED" }), null);
  assert.equal(replyDueAt({ ...t, priority: "odd" })?.toISOString(), "2026-12-16T10:00:00.000Z");
});

test("category guess, order number and reference", () => {
  assert.equal(guessCategory("My parcel is not received yet"), "DELIVERY");
  assert.equal(guessCategory("Refund for cancelled order?"), "PAYMENT");
  assert.equal(guessCategory("The pack came broken"), "RETURN");
  assert.equal(guessCategory("hello"), "GENERAL");
  assert.equal(orderNumberIn("about nfz-100021 please"), "NFZ-100021");
  assert.equal(orderNumberIn("no order"), null);
  assert.equal(ticketRef(1004), "T-1004");
});
