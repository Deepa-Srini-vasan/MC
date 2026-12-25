/**
 * "Millet harvest run" (/play): the game rules, kept free of React and the canvas so they can be tested.
 * Just for fun: nothing here touches orders, points or the server; progress is saved in the player's
 * own browser (localStorage).
 *
 * The game is played in harvest days. Each day lasts DAY_SECONDS and has a coin goal (1–3 stars).
 * Drive the harvester over ripe millet to fill the basket, then unload at the village mill: open mill
 * orders ("bring 12 ragi") pay a bonus, everything else sells at today's price. Coins buy upgrades
 * (bigger basket, faster wheels, wider cutter) and new fields. Cut millet grows back.
 */

export const WORLD_W = 1200;
export const WORLD_H = 820;
export const CELL = 24; // size of one crop patch, in world units
export const SAVE_KEY = "nfz-millet-harvest-v2";
export const DAY_SECONDS = 150;
export const ORDER_SLOTS = 2;

export type CropId = "foxtail" | "ragi" | "jowar" | "bajra";
export const CROP_IDS: CropId[] = ["foxtail", "ragi", "jowar", "bajra"];
/** value = coins per patch at a normal price; regrow = seconds until a cut patch is ripe again. */
export const CROPS: Record<CropId, { value: number; regrow: number }> = {
  foxtail: { value: 1, regrow: 14 },
  ragi: { value: 2, regrow: 18 },
  jowar: { value: 3, regrow: 22 },
  bajra: { value: 5, regrow: 28 },
};

export type Field = { id: string; crop: CropId; x: number; y: number; cols: number; rows: number; price: number };
/** The farm. Fields with price 0 are yours from the start. */
export const FIELDS: Field[] = [
  { id: "f1", crop: "foxtail", x: 120, y: 120, cols: 10, rows: 8, price: 0 },
  { id: "f2", crop: "foxtail", x: 120, y: 470, cols: 10, rows: 8, price: 60 },
  { id: "f3", crop: "ragi", x: 470, y: 470, cols: 10, rows: 8, price: 220 },
  { id: "f4", crop: "jowar", x: 820, y: 470, cols: 10, rows: 8, price: 600 },
  { id: "f5", crop: "bajra", x: 820, y: 120, cols: 10, rows: 8, price: 1500 },
];
/** Drive in here to unload the basket. */
export const MILL = { x: 530, y: 150, w: 140, h: 140 };
/** Buildings the harvester has to drive around (round, r = how close its middle can get). The mill comes first. */
export const SOLIDS = [
  { id: "mill", x: 600, y: 104, r: 64 },
  { id: "silo", x: 706, y: 84, r: 42 },
  { id: "house", x: 440, y: 72, r: 58 },
  { id: "well", x: 768, y: 176, r: 32 },
] as const;
export const START = { x: 600, y: 360 };

export type UpgradeId = "basket" | "speed" | "cutter";
/** Each upgrade: the value at every level, and the price of each next level. */
export const UPGRADES: Record<UpgradeId, { values: number[]; prices: number[] }> = {
  basket: { values: [20, 35, 55, 80, 120], prices: [40, 110, 280, 650] }, // patches it holds
  speed: { values: [110, 135, 160, 190, 220], prices: [35, 100, 250, 600] }, // world units per second
  cutter: { values: [16, 22, 29, 36], prices: [70, 220, 550] }, // cutting radius
};

/** Total coins earned needed for each farmer title (index 0 = title 1). */
export const TITLE_AT = [0, 150, 700, 2500];

/** Coins to earn on `day` for one star; two stars at ×1.5, three at ×2. */
export function dayGoal(day: number): number {
  return 40 + 30 * (day - 1) + 6 * (day - 1) ** 2;
}
export function starsFor(day: number, coins: number): number {
  const g = dayGoal(day);
  return coins >= g * 2 ? 3 : coins >= g * 1.5 ? 2 : coins >= g ? 1 : 0;
}

export type Save = {
  v: 2; coins: number; earned: number; up: Record<UpgradeId, number>; owned: string[]; sales: number;
  day: number; // the day being played (moves on once a day gets at least one star)
  stars: Record<string, number>; // best stars per day
};

export function newSave(): Save {
  return {
    v: 2, coins: 0, earned: 0, up: { basket: 0, speed: 0, cutter: 0 },
    owned: FIELDS.filter((f) => f.price === 0).map((f) => f.id), sales: 0, day: 1, stars: {},
  };
}

const int = (n: unknown) => Math.max(0, Math.floor(Number(n) || 0));

/** Reads saved progress; anything broken or from another version starts fresh. */
export function loadSave(raw: string | null): Save {
  try {
    const s = raw ? JSON.parse(raw) : null;
    if (!s || s.v !== 2) return newSave();
    const up = {} as Record<UpgradeId, number>;
    (Object.keys(UPGRADES) as UpgradeId[]).forEach((k) => { up[k] = Math.min(UPGRADES[k].values.length - 1, int(s.up?.[k])); });
    const ids = new Set(FIELDS.map((f) => f.id));
    const owned: string[] = Array.isArray(s.owned) ? s.owned.filter((id: unknown) => typeof id === "string" && ids.has(id)) : [];
    for (const f of FIELDS) if (f.price === 0 && !owned.includes(f.id)) owned.push(f.id);
    const stars: Record<string, number> = {};
    if (s.stars && typeof s.stars === "object") for (const [k, v] of Object.entries(s.stars)) if (/^\d+$/.test(k)) stars[k] = Math.min(3, int(v));
    return { v: 2, coins: int(s.coins), earned: int(s.earned), up, owned: [...new Set(owned)], sales: int(s.sales), day: Math.max(1, int(s.day)), stars };
  } catch {
    return newSave();
  }
}

export const stat = (s: Save, k: UpgradeId) => UPGRADES[k].values[s.up[k]];
/** Price of the next level, or null when it is already at the top. */
export const nextPrice = (s: Save, k: UpgradeId): number | null => UPGRADES[k].prices[s.up[k]] ?? null;
export const ownedCrops = (s: Save): CropId[] => CROP_IDS.filter((c) => FIELDS.some((f) => f.crop === c && s.owned.includes(f.id)));

export function titleOf(earned: number): number {
  let l = 1;
  TITLE_AT.forEach((need, i) => { if (earned >= need) l = i + 1; });
  return l;
}

export type Buy = { ok: true; save: Save } | { ok: false; reason: "max" | "coins" | "owned" | "unknown" };

export function buyUpgrade(s: Save, k: UpgradeId): Buy {
  const price = nextPrice(s, k);
  if (price === null) return { ok: false, reason: "max" };
  if (s.coins < price) return { ok: false, reason: "coins" };
  return { ok: true, save: { ...s, coins: s.coins - price, up: { ...s.up, [k]: s.up[k] + 1 } } };
}

export function buyField(s: Save, id: string): Buy {
  const f = FIELDS.find((x) => x.id === id);
  if (!f) return { ok: false, reason: "unknown" };
  if (s.owned.includes(id)) return { ok: false, reason: "owned" };
  if (s.coins < f.price) return { ok: false, reason: "coins" };
  return { ok: true, save: { ...s, coins: s.coins - f.price, owned: [...s.owned, id] } };
}

// ---------------------------------------------------------------- market and orders

/** Today's price for each crop, as a multiplier of its normal value (0.8 – 1.4). */
export type Prices = Record<CropId, number>;
export function rollPrices(rnd: () => number): Prices {
  const p = {} as Prices;
  for (const c of CROP_IDS) p[c] = Math.round((0.8 + rnd() * 0.6) * 10) / 10;
  return p;
}
/** Coins one patch sells for today, in tenths (the sale total is rounded once). */
export const priceOf = (prices: Prices, crop: CropId) => Math.round(CROPS[crop].value * prices[crop] * 10) / 10;

export type Order = { id: number; crop: CropId; need: number; reward: number };

/** A new mill order for one of your crops, sized to fit in your basket. */
export function makeOrder(s: Save, prices: Prices, id: number, rnd: () => number): Order {
  const crops = ownedCrops(s);
  const crop = crops[Math.floor(rnd() * crops.length)] ?? "foxtail";
  const cap = stat(s, "basket");
  const need = Math.max(5, Math.round(cap * (0.3 + rnd() * 0.4)));
  // An order pays about double what the same millet would sell for.
  const reward = Math.round(need * priceOf(prices, crop) * 2) + 5;
  return { id, crop, need, reward };
}

// ---------------------------------------------------------------- the running game

/** `grownAt[i]` = game time (seconds) when patch i is ripe; ≤ time means ready to cut. */
export type Patch = { field: Field; grownAt: Float64Array };
export type Basket = Record<CropId, number>;
export type Game = {
  save: Save;
  phase: "play" | "summary";
  time: number; // seconds since the game started (crops use this)
  dayTime: number; // seconds into today
  dayCoins: number; // coins earned today
  dayOrders: number; // orders completed today
  x: number; y: number; angle: number; moving: boolean;
  basket: Basket;
  prices: Prices;
  orders: Order[];
  nextOrderId: number;
  patches: Patch[];
  rnd: () => number;
};
export type Sale = { coins: number; orders: Order[] };
export type Events = { cut: CropId[]; sale: Sale | null; full: boolean; dayOver: boolean };

const emptyBasket = (): Basket => ({ foxtail: 0, ragi: 0, jowar: 0, bajra: 0 });
export const basketCount = (b: Basket) => b.foxtail + b.ragi + b.jowar + b.bajra;

export function newGame(save: Save, rnd: () => number = Math.random): Game {
  const prices = rollPrices(rnd);
  const g: Game = {
    save, phase: "play", time: 0, dayTime: 0, dayCoins: 0, dayOrders: 0,
    x: START.x, y: START.y, angle: -Math.PI / 2, moving: false,
    basket: emptyBasket(), prices, orders: [], nextOrderId: 1,
    patches: FIELDS.map((field) => ({ field, grownAt: new Float64Array(field.cols * field.rows) })),
    rnd,
  };
  fillOrders(g);
  return g;
}

function fillOrders(g: Game) {
  while (g.orders.length < ORDER_SLOTS) g.orders.push(makeOrder(g.save, g.prices, g.nextOrderId++, g.rnd));
}

export function patchCentre(f: Field, i: number) {
  return { x: f.x + (i % f.cols) * CELL + CELL / 2, y: f.y + Math.floor(i / f.cols) * CELL + CELL / 2 };
}

/** Where the cutter is: just in front of the harvester. */
export function cutterAt(g: Game) {
  return { x: g.x + Math.cos(g.angle) * 18, y: g.y + Math.sin(g.angle) * 18 };
}

export const inMill = (x: number, y: number) => x >= MILL.x && x <= MILL.x + MILL.w && y >= MILL.y && y <= MILL.y + MILL.h;

/** Unloads the basket: orders that can be filled are paid first, the rest sells at today's price. */
export function sell(g: Game): Sale {
  const done: Order[] = [];
  let coins = 0;
  for (const o of [...g.orders]) {
    if (g.basket[o.crop] >= o.need) {
      g.basket[o.crop] -= o.need;
      coins += o.reward;
      done.push(o);
      g.orders = g.orders.filter((x) => x.id !== o.id);
    }
  }
  let market = 0;
  for (const c of CROP_IDS) {
    market += g.basket[c] * priceOf(g.prices, c);
    g.basket[c] = 0;
  }
  coins += Math.round(market);
  g.dayCoins += coins;
  g.dayOrders += done.length;
  g.save = { ...g.save, coins: g.save.coins + coins, earned: g.save.earned + coins, sales: g.save.sales + 1 };
  fillOrders(g);
  return { coins, orders: done };
}

const TURN = 7; // radians per second

/**
 * Moves the harvester for `dt` seconds towards `dir` (a vector, length ≤ 1; null = stand still),
 * cuts ripe patches under the cutter while the basket has room, unloads at the mill and ends the day
 * when time is up. Changes `g` in place (it runs every frame) and returns what happened.
 */
export function step(g: Game, dir: { x: number; y: number } | null, dt: number): Events {
  const ev: Events = { cut: [], sale: null, full: false, dayOver: false };
  if (g.phase !== "play") return ev;
  g.time += dt;
  g.dayTime += dt;
  const len = dir ? Math.hypot(dir.x, dir.y) : 0;
  g.moving = len > 0.05;
  if (g.moving && dir) {
    const want = Math.atan2(dir.y, dir.x);
    let diff = want - g.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    g.angle += Math.sign(diff) * Math.min(Math.abs(diff), TURN * dt);
    // Slow down while turning sharply, like a real machine.
    const v = stat(g.save, "speed") * Math.min(1, len) * (Math.abs(diff) > 1.2 ? 0.45 : 1);
    g.x = Math.min(WORLD_W - 20, Math.max(20, g.x + Math.cos(g.angle) * v * dt));
    g.y = Math.min(WORLD_H - 20, Math.max(20, g.y + Math.sin(g.angle) * v * dt));
    for (const s of SOLIDS) {
      // Nothing can drive in behind the buildings on the north side, where the player could not see it.
      const dx = g.x - s.x, dy = s.y < 130 ? Math.max(0, g.y - s.y) : g.y - s.y, d = Math.hypot(dx, dy);
      if (d < s.r) { g.x = s.x + (d ? dx / d : 0) * s.r; g.y = s.y + (d ? dy / d : 1) * s.r; }
    }
  }

  const cap = stat(g.save, "basket");
  const r = stat(g.save, "cutter");
  const c = cutterAt(g);
  for (const p of g.patches) {
    const f = p.field;
    if (!g.save.owned.includes(f.id)) continue;
    if (c.x + r < f.x || c.x - r > f.x + f.cols * CELL || c.y + r < f.y || c.y - r > f.y + f.rows * CELL) continue;
    for (let i = 0; i < p.grownAt.length; i++) {
      if (p.grownAt[i] > g.time) continue;
      const m = patchCentre(f, i);
      if ((m.x - c.x) ** 2 + (m.y - c.y) ** 2 > r * r) continue;
      if (basketCount(g.basket) >= cap) { ev.full = true; break; }
      p.grownAt[i] = g.time + CROPS[f.crop].regrow;
      g.basket[f.crop]++;
      ev.cut.push(f.crop);
    }
  }
  if (basketCount(g.basket) >= cap) ev.full = true;

  if (basketCount(g.basket) > 0 && inMill(g.x, g.y)) ev.sale = sell(g);

  if (g.dayTime >= DAY_SECONDS) {
    g.phase = "summary";
    ev.dayOver = true;
    const stars = starsFor(g.save.day, g.dayCoins);
    const key = String(g.save.day);
    g.save = {
      ...g.save,
      stars: { ...g.save.stars, [key]: Math.max(g.save.stars[key] ?? 0, stars) },
    };
  }
  return ev;
}

/** Starts the next day (or the same day again when it got no star): new prices and orders. */
export function startDay(g: Game): void {
  const passed = starsFor(g.save.day, g.dayCoins) > 0;
  if (passed) g.save = { ...g.save, day: g.save.day + 1 };
  g.phase = "play";
  g.dayTime = 0;
  g.dayCoins = 0;
  g.dayOrders = 0;
  g.prices = rollPrices(g.rnd);
  g.orders = [];
  fillOrders(g);
}

/** Buying a field adds its crop to the orders on offer from now on; refresh orders that cannot be met. */
export function refreshOrders(g: Game): void {
  const crops = ownedCrops(g.save);
  g.orders = g.orders.filter((o) => crops.includes(o.crop));
  fillOrders(g);
}

/** 0–1 how far a cut patch has grown back (1 = ripe). */
export function regrowth(p: Patch, i: number, time: number): number {
  const left = p.grownAt[i] - time;
  return left <= 0 ? 1 : 1 - left / CROPS[p.field.crop].regrow;
}
