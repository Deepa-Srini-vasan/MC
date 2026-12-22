/**
 * Store chat rules (src/lib/messaging/chatRules.ts).
 * Run: npx tsx --test src/lib/messaging/chat.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AWAY_AFTER_MS, REPLY_ALERT_GAP_MS, cleanBody, cleanPage, isOnline, matchFaqs, shouldAlertReply } from "@/lib/messaging/chatRules";

// 10:00 IST = 04:30 UTC
const ist = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 4, h - 5, m - 30));

test("online hours are in India time", () => {
  assert.equal(isOnline(ist(9, 59), 10, 18), false);
  assert.equal(isOnline(ist(10), 10, 18), true);
  assert.equal(isOnline(ist(17, 59), 10, 18), true);
  assert.equal(isOnline(ist(18), 10, 18), false);
  // Spanning midnight, all day, never
  assert.equal(isOnline(ist(23), 20, 2), true);
  assert.equal(isOnline(ist(12), 20, 2), false);
  assert.equal(isOnline(ist(3), 0, 24), true);
  assert.equal(isOnline(ist(12), 9, 9), false);
});

test("messages are cleaned: control and direction characters gone, line breaks kept", () => {
  assert.equal(cleanBody("  hi\u0000 there‮ \r\n\r\n\r\n\r\nok  "), "hi there \n\nok");
  assert.equal(cleanBody("x".repeat(5000)).length, 1000);
  assert.equal(cleanBody(" \n\t "), "");
});

test("FAQ suggestions need a word in the question and rank question hits first", () => {
  const faqs = [
    { question: "Do you offer cash on delivery?", answer: "Yes, COD is available up to ₹3,000." },
    { question: "How long does delivery take?", answer: "2–5 days. Cash on delivery orders are confirmed by WhatsApp." },
    { question: "Are your products gluten free?", answer: "Millets are naturally gluten free." },
  ];
  assert.deepEqual(matchFaqs("cash on delivery", faqs).map((f) => f.question), ["Do you offer cash on delivery?", "How long does delivery take?"]);
  assert.deepEqual(matchFaqs("is it gluten-free?", faqs).map((f) => f.question), ["Are your products gluten free?"]);
  assert.deepEqual(matchFaqs("how are you", faqs), []);
  assert.equal(matchFaqs("டெலிவரி", [{ question: "டெலிவரி எப்போது?", answer: "" }]).length, 1);
});

test("a reply goes to WhatsApp only when the visitor left, gave a mobile and wasn't told recently", () => {
  const now = new Date("2026-12-04T10:00:00Z");
  const away = new Date(+now - AWAY_AFTER_MS);
  assert.equal(shouldAlertReply({ phone: "9876543210", customerSeenAt: away, replyAlertAt: null }, now), true);
  assert.equal(shouldAlertReply({ phone: "9876543210", customerSeenAt: new Date(+now - 30_000), replyAlertAt: null }, now), false);
  assert.equal(shouldAlertReply({ phone: null, customerSeenAt: away, replyAlertAt: null }, now), false);
  assert.equal(shouldAlertReply({ phone: "9876543210", customerSeenAt: away, replyAlertAt: new Date(+now - REPLY_ALERT_GAP_MS + 60_000) }, now), false);
  assert.equal(shouldAlertReply({ phone: "9876543210", customerSeenAt: null, replyAlertAt: new Date(+now - REPLY_ALERT_GAP_MS) }, now), true);
});

test("only a plain path is kept for where the chat started", () => {
  assert.equal(cleanPage("/p/ragi-flour?q=my+phone#x"), "/p/ragi-flour");
  assert.equal(cleanPage("https://evil.example/"), null);
  assert.equal(cleanPage("//evil.example"), null);
});
