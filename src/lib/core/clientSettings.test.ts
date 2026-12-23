import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/core/settings";
import { starterFaqs } from "@/lib/content/faq";
import { RETURN_WINDOW_DAYS } from "@/lib/orders/returns";

/** The client's answers (docs/client/client-questionnaire-2026-12-13.md) are what a new store starts with. */
test("a new store starts with the client's checkout and delivery choices", () => {
  const { freeShippingAbovePaise, minOrderPaise, guestCheckoutOn, codMaxOrderPaise, reviewRequestDays } = DEFAULT_SETTINGS;
  assert.deepEqual({ freeShippingAbovePaise, minOrderPaise, guestCheckoutOn, codMaxOrderPaise, reviewRequestDays }, {
    freeShippingAbovePaise: 100000, minOrderPaise: 29900, guestCheckoutOn: 0, codMaxOrderPaise: 0, reviewRequestDays: 5,
  });
});

test("starter FAQs match those choices and the 48-hour returns window", () => {
  const text = starterFaqs(DEFAULT_SETTINGS).map((f) => f.answer).join("\n");
  assert.match(text, /free on orders of ₹1,000 or more/);
  assert.match(text, /Cash on delivery isn't available/);
  assert.ok(Object.values(RETURN_WINDOW_DAYS).every((d) => d === 2));
  assert.match(text, /within 48 hours of delivery/);
});
