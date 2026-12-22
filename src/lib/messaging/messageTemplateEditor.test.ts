import { test } from "node:test";
import assert from "node:assert/strict";
import { MESSAGE_TEMPLATES } from "@/lib/messaging/messageTemplates";
import { applyOverride, canSwitchOff, cleanOverride, fillWording, groupKeys, overrideState, placeholders, wordingProblem, type TemplateOverride } from "@/lib/messaging/messageTemplateRules";

const ov = (o: Partial<TemplateOverride>): TemplateOverride => ({
  key: "order_shipped", waName: null, waLanguage: null, taName: null, hiName: null, smsTemplateId: null, dltTemplateId: null, wording: null, isOff: false, ...o,
});

test("wording must use exactly the code's variables", () => {
  assert.deepEqual(placeholders("Hi {{1}}, see {{ 2 }} and {{1}}"), [1, 2, 1]);
  assert.equal(wordingProblem("", 2), null);
  assert.equal(wordingProblem("Order {{1}} shipped: {{2}}", 2), null);
  assert.match(wordingProblem("Order {{1}} shipped", 2)!, /\{\{2\}\}/);
  assert.match(wordingProblem("Order {{3}}", 1)!, /only/);
  assert.match(wordingProblem("Order {name}", 0)!, /only as/);
  assert.match(wordingProblem("Hello {{1}}", 0)!, /no variables/);
  assert.match(wordingProblem("x".repeat(1025), 0)!, /1024/);
  assert.equal(fillWording("Order {{1}}: {{2}} {{3}}", ["NFZ-1", "link"]), "Order NFZ-1: link {{3}}");
});

test("cleanOverride validates names and ids", () => {
  const ok = cleanOverride({ waName: " MC_Order_Shipped2 ", waLanguage: "en_US", wording: "Order {{1}} shipped. Track: {{2}}" }, 2);
  assert.ok("ok" in ok && ok.ok.waName === "mc_order_shipped2" && ok.ok.waLanguage === "en_US" && ok.ok.smsTemplateId === null);
  assert.ok("error" in cleanOverride({ waName: "bad name" }, 1));
  assert.ok("error" in cleanOverride({ waLanguage: "english" }, 1));
  assert.ok("error" in cleanOverride({ smsTemplateId: "abc12345" }, 1));
  assert.ok("ok" in cleanOverride({ smsTemplateId: "abc12345", dltTemplateId: "1107161234567890123" }, 1));
  assert.ok("error" in cleanOverride({ smsTemplateId: "abc12345", dltTemplateId: "12" }, 1));
});

test("applyOverride keeps variables, swaps names", () => {
  const spec = MESSAGE_TEMPLATES.order_shipped;
  const s = applyOverride(spec, ov({ waName: "nfz_shipped_v2", waLanguage: "en_US", smsTemplateId: "abc12345", dltTemplateId: "1107161234567890123", wording: "Shipped {{1}} {{2}}" }));
  assert.equal(s.whatsapp?.name, "nfz_shipped_v2");
  assert.equal(s.whatsapp?.language, "en_US");
  assert.deepEqual(s.whatsapp?.params, spec.whatsapp?.params);
  assert.deepEqual(s.sms, { msg91TemplateId: "abc12345", dltTemplateId: "1107161234567890123", params: ["orderNumber", "link"] });
  assert.equal(s.sample, "Shipped {{1}} {{2}}");
  assert.equal(applyOverride(spec, null), spec);
  assert.equal(applyOverride(spec, ov({})).whatsapp?.name, spec.whatsapp?.name);
});

test("switch-off rules, states and groups", () => {
  assert.equal(canSwitchOff("login_otp", MESSAGE_TEMPLATES.login_otp), false);
  assert.equal(canSwitchOff("batch_recall", MESSAGE_TEMPLATES.batch_recall), false);
  assert.equal(canSwitchOff("order_packed", MESSAGE_TEMPLATES.order_packed), true);
  assert.equal(overrideState(null), "default");
  assert.equal(overrideState(ov({ isOff: true, waName: "x" })), "off");
  assert.equal(overrideState(ov({ wording: "x" })), "changed");
  const groups = groupKeys(Object.keys(MESSAGE_TEMPLATES));
  const all = groups.flatMap((g) => g.keys);
  assert.equal(all.length, Object.keys(MESSAGE_TEMPLATES).length);
  assert.equal(new Set(all).size, all.length);
  assert.ok(groups.find((g) => g.title === "Local delivery")?.keys.includes("order_confirmed_local"));
});
