/**
 * Local delivery slot rules (IST dates, cut-offs, capacity, labels, OTP).
 * Run: npx tsx --test src/lib/shipping/localSlots.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, anyOpenSlot, bookingKey, cutoffAt, dayLabel, deliveryModeChangeRefused, istInstant, istParts, isYmd, listSlotDays,
  otpFrom, otpMatches, parseClock, slotLabel, slotProblem, timeRange, toClock, type SlotTemplate,
} from "@/lib/shipping/localSlots";

const t = (id: string, start: string, end: string, extra: Partial<SlotTemplate> = {}): SlotTemplate => ({
  id, startMin: parseClock(start)!, endMin: parseClock(end)!, days: "0,1,2,3,4,5,6", capacity: 2, leadMinutes: 60, active: true, ...extra,
});
const morning = t("m", "09:00", "12:00");
const noon = t("n", "12:00", "15:00");
const evening = t("e", "16:00", "19:00");
const ctx = (now: Date, booked = 0, holidays: string[] = []) => ({ now, days: 3, holidays: new Set(holidays), booked });

// 2026-12-03 is a Thursday.
const ist = (ymd: string, hhmm: string) => istInstant(ymd, parseClock(hhmm)!);

test("IST parts do not depend on the server time zone", () => {
  // 20:00 UTC on 2 Dec is 01:30 on 3 Dec in India.
  const p = istParts(new Date("2026-12-02T20:00:00Z"));
  assert.deepEqual(p, { ymd: "2026-12-03", minutes: 90, dow: 4 });
  assert.equal(ist("2026-12-03", "08:00").toISOString(), "2026-12-03T02:30:00.000Z");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.ok(isYmd("2026-12-03"));
  assert.ok(!isYmd("2026-02-30"));
  assert.ok(!isYmd("3/12/2026"));
});

test("cut-off: same-day slot closes lead minutes before it starts (IST)", () => {
  assert.equal(cutoffAt(morning, "2026-12-03").toISOString(), ist("2026-12-03", "08:00").toISOString());
  assert.equal(slotProblem(morning, "2026-12-03", ctx(ist("2026-12-03", "07:59"))), null);
  assert.equal(slotProblem(morning, "2026-12-03", ctx(ist("2026-12-03", "08:00"))), "CUTOFF");
  // At 08:00 the evening slot is still open; tomorrow's morning slot too.
  assert.equal(slotProblem(evening, "2026-12-03", ctx(ist("2026-12-03", "08:00"))), null);
  assert.equal(slotProblem(morning, "2026-12-04", ctx(ist("2026-12-03", "23:30"))), null);
});

test("capacity, days of week, holidays, range and inactive slots", () => {
  const now = ist("2026-12-03", "06:00");
  assert.equal(slotProblem(morning, "2026-12-03", ctx(now, 1)), null);
  assert.equal(slotProblem(morning, "2026-12-03", ctx(now, 2)), "FULL");
  assert.equal(slotProblem({ ...morning, days: "1,2,3,5,6" }, "2026-12-03", ctx(now)), "DAY"); // no Thursdays
  assert.equal(slotProblem(morning, "2026-12-04", ctx(now, 0, ["2026-12-04"])), "HOLIDAY");
  assert.equal(slotProblem(morning, "2026-12-02", ctx(now)), "RANGE"); // yesterday
  assert.equal(slotProblem(morning, "2026-12-06", ctx(now)), "RANGE"); // today + 3 = beyond 3 days
  assert.equal(slotProblem(morning, "2026-12-05", ctx(now)), null);
  assert.equal(slotProblem({ ...morning, active: false }, "2026-12-03", ctx(now)), "INACTIVE");
  assert.equal(slotProblem(null, "2026-12-03", ctx(now)), "UNKNOWN");
  assert.equal(slotProblem(morning, "2026-13-01", ctx(now)), "DATE");
});

test("slot listing drops past cut-off and holidays, keeps full slots greyed", () => {
  const now = ist("2026-12-03", "11:30"); // morning + noon closed today, evening open
  const booked = new Map([[bookingKey("2026-12-03", "e"), 2], [bookingKey("2026-12-04", "m"), 1]]);
  const days = listSlotDays([evening, noon, morning, { ...t("x", "20:00", "21:00"), active: false }], { now, days: 3, holidays: new Set(["2026-12-05"]), booked });
  assert.deepEqual(days.map((d) => d.date), ["2026-12-03", "2026-12-04"]);
  assert.deepEqual(days[0].slots.map((s) => [s.slotId, s.full]), [["e", true]]);
  assert.deepEqual(days[1].slots.map((s) => [s.slotId, s.full, s.booked]), [["m", false, 1], ["n", false, 0], ["e", false, 0]]);
  assert.ok(anyOpenSlot(days));
  // Everything full → nothing open.
  const allFull = listSlotDays([evening], { now, days: 1, holidays: new Set(), booked: new Map([[bookingKey("2026-12-03", "e"), 9]]) });
  assert.equal(anyOpenSlot(allFull), false);
});

test("labels", () => {
  assert.equal(timeRange(540, 720), "9 am–12 pm");
  assert.equal(timeRange(720, 900), "12–3 pm");
  assert.equal(timeRange(960, 1140), "4–7 pm");
  assert.equal(timeRange(570, 690), "9:30–11:30 am");
  assert.equal(dayLabel("2026-12-03"), "Thu 3 Dec");
  assert.equal(slotLabel("2026-12-05", 960, 1140), "Sat 5 Dec, 4–7 pm");
  assert.equal(toClock(965), "16:05");
  assert.equal(parseClock("24:00"), null);
});

test("address change may not move an order in or out of local delivery", () => {
  assert.equal(deliveryModeChangeRefused({ deliveryMode: "LOCAL", shipPincode: "637211" }, "637214", true), false);
  assert.equal(deliveryModeChangeRefused({ deliveryMode: "LOCAL", shipPincode: "637211" }, "600001", false), true);
  assert.equal(deliveryModeChangeRefused({ deliveryMode: "COURIER", shipPincode: "600001" }, "637211", true), true);
  // Same pincode (e.g. slots were full at checkout): fixing the street is fine.
  assert.equal(deliveryModeChangeRefused({ deliveryMode: "COURIER", shipPincode: "637211" }, "637211", true), false);
  assert.equal(deliveryModeChangeRefused({ deliveryMode: "COURIER", shipPincode: "600001" }, "600002", false), false);
});

test("delivery OTP", () => {
  assert.equal(otpFrom(0), "1000");
  assert.equal(otpFrom(0.99999999), "9999");
  assert.match(otpFrom(Math.random()), /^[1-9]\d{3}$/);
  assert.ok(otpMatches("4821", "4821"));
  assert.ok(otpMatches("4821", " 48-21 "));
  assert.ok(!otpMatches("4821", "4822"));
  assert.ok(!otpMatches("4821", "48210"));
  assert.ok(!otpMatches("4821", ""));
  assert.ok(!otpMatches(null, "4821"));
});
