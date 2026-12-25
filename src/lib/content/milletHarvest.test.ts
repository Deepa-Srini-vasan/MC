/**
 * "Millet harvest run" game rules (src/lib/content/milletHarvest.ts).
 * Run: npx tsx --test src/lib/content/milletHarvest.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CELL, CROPS, DAY_SECONDS, FIELDS, MILL, ORDER_SLOTS, SOLIDS, UPGRADES, WORLD_H, WORLD_W,
  basketCount, buyField, buyUpgrade, dayGoal, loadSave, makeOrder, newGame, newSave, nextPrice, ownedCrops,
  patchCentre, priceOf, refreshOrders, regrowth, rollPrices, sell, starsFor, startDay, stat, step, titleOf,
  type Game,
} from "@/lib/content/milletHarvest";

const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };
const first = FIELDS[0];
const game = () => newGame(newSave(), seq(0.5));
/** Put the harvester so its cutter sits on patch `i` of the first field, facing right. */
function parkOn(g: Game, i: number) {
  const m = patchCentre(first, i);
  g.angle = 0; g.x = m.x - 18; g.y = m.y;
}

test("a new save owns only the free fields, day 1, no coins", () => {
  const s = newSave();
  assert.equal(s.coins, 0);
  assert.equal(s.day, 1);
  assert.deepEqual(s.owned, FIELDS.filter((f) => f.price === 0).map((f) => f.id));
  assert.deepEqual(ownedCrops(s), ["foxtail"]);
});

test("fields and the mill fit on the farm without overlapping", () => {
  const boxes = [...FIELDS.map((f) => ({ x: f.x, y: f.y, w: f.cols * CELL, h: f.rows * CELL })), MILL];
  for (const b of boxes) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= WORLD_W && b.y + b.h <= WORLD_H);
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
    const A = boxes[a], B = boxes[b];
    assert.ok(A.x + A.w <= B.x || B.x + B.w <= A.x || A.y + A.h <= B.y || B.y + B.h <= A.y, `boxes ${a} and ${b} overlap`);
  }
});

test("a new game has today's prices and two orders for crops you grow", () => {
  const g = game();
  assert.equal(g.orders.length, ORDER_SLOTS);
  g.orders.forEach((o) => { assert.equal(o.crop, "foxtail"); assert.ok(o.need <= stat(g.save, "basket")); });
  for (const p of Object.values(g.prices)) assert.ok(p >= 0.8 && p <= 1.4);
});

test("driving moves the harvester towards the input and stays on the farm", () => {
  const g = game();
  const x0 = g.x;
  g.angle = 0;
  step(g, { x: 1, y: 0 }, 0.5);
  assert.ok(g.x > x0);
  for (let k = 0; k < 100; k++) step(g, { x: 1, y: 0 }, 0.1);
  assert.ok(g.x <= WORLD_W - 20);
});

test("the cutter cuts ripe patches of an owned field into the basket, by crop", () => {
  const g = game();
  parkOn(g, 12);
  const ev = step(g, null, 0.016);
  assert.ok(ev.cut.length > 0);
  assert.equal(g.basket.foxtail, ev.cut.length);
  assert.equal(step(g, null, 0.016).cut.length, 0); // not again until it grows back
});

test("fields you do not own are not cut, and a full basket stops cutting", () => {
  const g = game();
  const locked = FIELDS.find((f) => f.price > 0)!;
  const m = patchCentre(locked, 12);
  g.angle = 0; g.x = m.x - 18; g.y = m.y;
  assert.equal(step(g, null, 0.016).cut.length, 0);
  const h = game();
  h.basket.foxtail = stat(h.save, "basket");
  parkOn(h, 12);
  const ev = step(h, null, 0.016);
  assert.equal(ev.cut.length, 0);
  assert.equal(ev.full, true);
});

test("cut patches grow back after their time", () => {
  const g = game();
  parkOn(g, 12);
  step(g, null, 0.016);
  const p = g.patches[0];
  assert.ok(regrowth(p, 12, g.time) < 1);
  assert.equal(regrowth(p, 12, g.time + CROPS[first.crop].regrow), 1);
});

test("selling pays orders first, the rest at today's price, and refills orders", () => {
  const g = game();
  g.orders = [{ id: 90, crop: "foxtail", need: 10, reward: 50 }, { id: 91, crop: "ragi", need: 5, reward: 40 }];
  g.basket.foxtail = 13;
  g.basket.ragi = 2;
  const sale = sell(g);
  assert.deepEqual(sale.orders.map((o) => o.id), [90]);
  assert.equal(sale.coins, 50 + Math.round(3 * priceOf(g.prices, "foxtail") + 2 * priceOf(g.prices, "ragi")));
  assert.equal(basketCount(g.basket), 0);
  assert.equal(g.save.coins, sale.coins);
  assert.equal(g.dayCoins, sale.coins);
  assert.equal(g.dayOrders, 1);
  assert.equal(g.orders.length, ORDER_SLOTS);
  assert.ok(g.orders.some((o) => o.id === 91));
});

test("driving into the mill with millet sells it", () => {
  const g = game();
  g.basket.foxtail = 4;
  g.x = MILL.x + MILL.w / 2; g.y = MILL.y + MILL.h / 2;
  const ev = step(g, null, 0.016);
  assert.ok(ev.sale && ev.sale.coins > 0);
  assert.equal(basketCount(g.basket), 0);
});

test("an order pays about twice the market price", () => {
  const s = newSave();
  const prices = rollPrices(seq(0.5));
  const o = makeOrder(s, prices, 1, seq(0.5));
  assert.ok(o.reward > o.need * priceOf(prices, o.crop) * 1.8);
});

test("days: time runs out, stars follow the goal, the next day only after a star", () => {
  const g = game();
  step(g, null, DAY_SECONDS);
  assert.equal(g.phase, "summary");
  assert.equal(step(g, { x: 1, y: 0 }, 1).cut.length, 0); // nothing happens between days
  startDay(g); // no coins: same day again
  assert.equal(g.save.day, 1);
  assert.equal(g.phase, "play");
  g.dayCoins = dayGoal(1) * 2;
  step(g, null, DAY_SECONDS);
  assert.equal(g.save.stars["1"], 3);
  startDay(g);
  assert.equal(g.save.day, 2);
  assert.equal(g.dayCoins, 0);
});

test("stars and goals", () => {
  assert.equal(starsFor(1, dayGoal(1) - 1), 0);
  assert.equal(starsFor(1, dayGoal(1)), 1);
  assert.equal(starsFor(1, dayGoal(1) * 1.5), 2);
  assert.equal(starsFor(1, dayGoal(1) * 2), 3);
  assert.ok(dayGoal(5) > dayGoal(2));
});

test("upgrades cost coins and stop at the top level", () => {
  let s = { ...newSave(), coins: 10_000 };
  const before = stat(s, "speed");
  const r = buyUpgrade(s, "speed");
  assert.ok(r.ok);
  s = r.save;
  assert.ok(stat(s, "speed") > before);
  assert.equal(s.coins, 10_000 - UPGRADES.speed.prices[0]);
  while (nextPrice(s, "speed") !== null) { const n = buyUpgrade(s, "speed"); assert.ok(n.ok); s = n.save; }
  assert.deepEqual(buyUpgrade(s, "speed"), { ok: false, reason: "max" });
  assert.deepEqual(buyUpgrade({ ...newSave(), coins: 0 }, "basket"), { ok: false, reason: "coins" });
});

test("fields can be bought once, and new crops then appear in orders", () => {
  const f = FIELDS.find((x) => x.crop === "ragi")!;
  const r = buyField({ ...newSave(), coins: f.price }, f.id);
  assert.ok(r.ok);
  assert.ok(ownedCrops(r.save).includes("ragi"));
  assert.deepEqual(buyField(r.save, f.id), { ok: false, reason: "owned" });
  assert.deepEqual(buyField(newSave(), f.id), { ok: false, reason: "coins" });
  const g = newGame(r.save, seq(0.99));
  g.orders = [{ id: 1, crop: "bajra", need: 5, reward: 9 }]; // a crop you do not grow
  refreshOrders(g);
  assert.ok(g.orders.every((o) => ownedCrops(g.save).includes(o.crop)));
});

test("farmer titles follow total coins earned", () => {
  assert.equal(titleOf(0), 1);
  assert.equal(titleOf(150), 2);
  assert.equal(titleOf(1_000_000), 4);
});

test("saves: broken or old ones start fresh, bad values are cleaned", () => {
  assert.deepEqual(loadSave(null), newSave());
  assert.deepEqual(loadSave("{nope"), newSave());
  assert.deepEqual(loadSave(JSON.stringify({ v: 1, coins: 50 })), newSave());
  const s = loadSave(JSON.stringify({ v: 2, coins: 12.7, earned: 40, up: { basket: 99, speed: -3 }, owned: ["f3", "nope"], sales: 2, day: 0, stars: { "1": 7, x: 2 } }));
  assert.equal(s.coins, 12);
  assert.equal(s.up.basket, UPGRADES.basket.values.length - 1);
  assert.equal(s.up.speed, 0);
  assert.equal(s.day, 1);
  assert.deepEqual(s.stars, { "1": 3 });
  assert.ok(s.owned.includes("f1") && s.owned.includes("f3") && !s.owned.includes("nope"));
});

test("balance: a steady player earns at least two stars on day 1 with the starting machine", () => {
  // Shuttle between the first field and the mill: fill the basket, sell, repeat.
  const g = game();
  const cap = stat(g.save, "basket");
  let trips = 0;
  while (g.phase === "play" && trips < 200) {
    // Cutting: sweep along the rows until the basket is full (time passes for the driving too).
    for (let row = 0; row < first.rows && basketCount(g.basket) < cap; row++) {
      for (let col = 0; col < first.cols && basketCount(g.basket) < cap; col++) {
        parkOn(g, row * first.cols + col);
        step(g, null, CELL / stat(g.save, "speed"));
      }
    }
    step(g, null, 2 * 400 / stat(g.save, "speed")); // drive to the mill and back (≈400 units each way)
    if (g.phase !== "play") break;
    sell(g);
    trips++;
  }
  assert.ok(starsFor(1, g.dayCoins) >= 2, `day 1 coins ${g.dayCoins}, goal ${dayGoal(1)}`);
});

test("the harvester drives around buildings and never hides behind them", () => {
  for (const s of SOLIDS) for (const from of [-30, 0, 30]) {
    const g = newGame(newSave(), () => 0.5);
    g.x = s.x + from; g.y = 330;
    for (let k = 0; k < 400; k++) {
      step(g, { x: 0, y: -1 }, 0.02);
      assert.ok(Math.hypot(g.x - s.x, g.y - s.y) >= s.r - 1, `${s.id}: drove into it`);
      if (s.y < 130) assert.ok(!(g.y < s.y && Math.abs(g.x - s.x) < s.r - 1), `${s.id}: went behind it`);
    }
  }
});
