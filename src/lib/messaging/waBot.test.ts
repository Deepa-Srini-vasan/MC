import { test } from "node:test";
import assert from "node:assert/strict";
import { RecentIds, botIntent, botLang, hoursText, offersReply, trackReply } from "@/lib/messaging/waBotRules";

test("menu choices by number, word or Tamil", () => {
  const cases: [string, string | null][] = [
    ["hi", "MENU"], ["Hello!", "MENU"], ["வணக்கம்", "MENU"], ["0", "MENU"], ["menu", "MENU"],
    ["1", "SHOP"], ["shop", "SHOP"], ["2", "TRACK"], ["Where is my order?", "TRACK"], ["track", "TRACK"],
    ["3", "OFFERS"], ["offers", "OFFERS"], ["சலுகைகள்", "OFFERS"], ["4", "BULK"], ["wholesale", "BULK"],
    ["5", "HUMAN"], ["talk to someone", "HUMAN"], ["customer care", "HUMAN"],
    ["Is the ragi noodles good for kids?", null], ["12", null], ["", null],
  ];
  for (const [text, want] of cases) assert.equal(botIntent(text), want, text);
});

test("Tamil when written in Tamil or a number from a Tamil account", () => {
  assert.equal(botLang("வணக்கம்"), "ta");
  assert.equal(botLang("hi", "ta"), "en");
  assert.equal(botLang("2", "ta"), "ta");
  assert.equal(botLang("2", "en"), "en");
  assert.equal(botLang("2"), "en");
});

test("track reply lists recent orders with tracking numbers", () => {
  const r = trackReply([{ number: "NFZ-100020", status: "SHIPPED", courier: "The Professional Couriers", awb: "123456" }, { number: "NFZ-100019", status: "DELIVERED", courier: "The Professional Couriers", awb: "999" }], "en", "https://x.in");
  assert.match(r, /NFZ-100020: shipped \(The Professional Couriers, tracking no\. 123456\)/);
  assert.match(r, /NFZ-100019: delivered$/m);
  assert.match(trackReply([], "ta", "https://x.in"), /ta\/track/);
});

test("offers reply skips tier-only offers", () => {
  const r = offersReply([{ label: "10% off over ₹999", firstOrderOnly: false, tiers: "" }, { label: "Gold only", firstOrderOnly: false, tiers: "GOLD" }, { label: "₹50 off", firstOrderOnly: true, tiers: "" }], "en", "https://x.in");
  assert.match(r, /10% off over ₹999/);
  assert.doesNotMatch(r, /Gold only/);
  assert.match(r, /₹50 off \(first order\)/);
  assert.match(offersReply([], "en", "https://x.in", 199900), /No special offers right now\. Free delivery over ₹1,999 always/);
  assert.doesNotMatch(offersReply([], "en", "https://x.in", 0), /Free delivery/);
});

test("hours and duplicate deliveries", () => {
  assert.equal(hoursText(10, 19), "10 am – 7 pm");
  const ids = new RecentIds(1000);
  assert.equal(ids.firstTime("wamid.1", 0), true);
  assert.equal(ids.firstTime("wamid.1", 500), false);
  assert.equal(ids.firstTime("wamid.1", 2000), true);
});
