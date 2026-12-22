import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSetting, checkSettingPairs, settingRule, type SettingKey } from "@/lib/core/settingRules";
import { DEFAULT_SETTINGS } from "@/lib/core/settings";

const ok = (key: SettingKey, raw: string) => {
  const r = checkSetting(key, "X", raw);
  assert.ok("value" in r, `${key}=${raw} should be allowed: ${"error" in r ? r.error : ""}`);
  return r.value;
};
const bad = (key: SettingKey, raw: string) => assert.ok("error" in checkSetting(key, "X", raw), `${key}=${raw} should be refused`);

test("on/off settings take only 0 or 1", () => {
  assert.equal(ok("guestCheckoutOn", "1"), 1);
  assert.equal(ok("guestCheckoutOn", "0"), 0);
  bad("guestCheckoutOn", "5");
  bad("guestCheckoutOn", "0.5");
  bad("guestCheckoutOn", "");
});

test("menu settings take only their listed options", () => {
  assert.equal(ok("courierRule", "3"), 3);
  bad("courierRule", "7");
  bad("partialCodMode", "-1");
  bad("paymentGateway", "2");
});

test("numbers are checked against their range and whole-number rule", () => {
  bad("codRiskBlockScore", "500");
  bad("chatOpenHour", "24");
  bad("payReminderMinutes", "30");
  bad("loyaltyEarnPct", "101");
  bad("reviewRequestDays", "2.5");
  bad("giftCardValidityMonths", "6");
  assert.equal(ok("loyaltyEarnPct", "2.5"), 2.5);
  assert.equal(ok("codMaxOrderPaise", "2999.50"), 2999.5);
  bad("codMaxOrderPaise", "29.999");
  bad("codMaxOrderPaise", "-1");
  bad("codMaxOrderPaise", "abc");
});

test("every default value passes its own rule", () => {
  for (const [key, v] of Object.entries(DEFAULT_SETTINGS) as [SettingKey, number][]) {
    const typed = key.endsWith("Paise") ? v / 100 : v;
    ok(key, String(typed));
    assert.ok(settingRule(key));
  }
});

test("rules between settings", () => {
  const d = { ...DEFAULT_SETTINGS } as Record<SettingKey, number>;
  assert.deepEqual(checkSettingPairs(d), []);
  assert.equal(checkSettingPairs({ ...d, chatOpenHour: 19, chatCloseHour: 10 }).length, 1);
  assert.equal(checkSettingPairs({ ...d, tierGoldPaise: d.tierSilverPaise }).length, 1);
  assert.equal(checkSettingPairs({ ...d, codRiskAdvanceScore: 90, codRiskBlockScore: 80 }).length, 1);
  assert.equal(checkSettingPairs({ ...d, b2bSlab2Cases: 5 }).length, 1);
});
