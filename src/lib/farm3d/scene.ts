import {
  CELL, CROP_IDS, DAY_SECONDS, FIELDS, MILL, SOLIDS, WORLD_H, WORLD_W, basketCount, cutterAt, regrowth, stat,
  type CropId, type Game,
} from "@/lib/content/milletHarvest";
import { Mesh, Renderer, mul, pose, type Copy, type Item, type Look, type Mat4 } from "./gl";
import { MAP_BOX, POND, driveHeight, landHeight, landMesh, paintMap } from "./land";
import { MAT, box, drum, rgb, seeded, type V3 } from "./geo";
import * as M from "./models";

type Bit = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; kind: "chip" | "puff" | "coin"; tint: V3; spin: number; to?: boolean };

const TILT = 0.86; // how steeply the camera looks down (radians)
const FOV = 0.56;
const GREEN = rgb("#6fa83c"), DUST = rgb("#dcc39a"), SMOKE = rgb("#f4efe6"), FALLOW = rgb("#8f9a62");
const GRAIN: Record<CropId, V3> = Object.fromEntries(CROP_IDS.map((c) => [c, rgb(M.CROP_LOOK[c].grain)])) as Record<CropId, V3>;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (a: number[], b: number[], t: number) => a.map((v, k) => lerp(v, b[k], t));

/** Morning, noon and evening light; the day's clock moves from one to the next. */
const HOURS = [
  { at: 0, dir: [-0.75, 0.72, 0.5], sun: [2.5, 2.0, 1.4], sky: [0.5, 0.6, 0.74], low: [0.34, 0.3, 0.2], haze: [0.75, 0.78, 0.7] },
  { at: 0.45, dir: [-0.3, 1.1, 0.5], sun: [2.2, 2.04, 1.72], sky: [0.46, 0.58, 0.72], low: [0.32, 0.33, 0.22], haze: [0.62, 0.78, 0.82] },
  { at: 1, dir: [0.85, 0.55, 0.45], sun: [2.75, 1.62, 0.82], sky: [0.5, 0.48, 0.62], low: [0.4, 0.27, 0.2], haze: [0.88, 0.62, 0.42] },
];
function lightAt(t: number) {
  const k = t < HOURS[1].at ? 0 : 1, a = HOURS[k], b = HOURS[k + 1], u = Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
  const d = blend(a.dir, b.dir, u), l = Math.hypot(...d);
  return { sun: d.map((v) => v / l), sunCol: blend(a.sun, b.sun, u), sky: blend(a.sky, b.sky, u), bounce: blend(a.low, b.low, u), haze: blend(a.haze, b.haze, u) };
}

/** The whole 3D farm. The game's rules stay in milletHarvest.ts; this only shows them. */
export class FarmScene {
  private r: Renderer;
  private fixed: Item[] = [];
  private crops = {} as Record<CropId, Mesh[]>;
  private stubs: Mesh; private signs: Mesh; private rails: Mesh;
  private body: Mesh; private bigWheel: Mesh; private smallWheel: Mesh; private heap: Mesh;
  private heads = new Map<number, { head: Mesh; reel: Mesh }>();
  private sails: Mesh; private hens: Mesh; private birds: Mesh; private ducks: Mesh;
  private bits: Bit[] = []; private meshes: Record<Bit["kind"], Mesh>;
  private trackMesh: Mesh; private trackAt: { x: number; z: number; yaw: number }[] = [];
  private cam = { x: 0, z: 0, dist: 0, zoom: 1.5, ready: false };
  private eye = [0, 1, 0]; private half = { w: 1, h: 1 };
  private roll = 0; private reelTurn = 0; private sailTurn = 0; private sailSpeed = 0.5;
  private pile = 0; private pileTint: V3 = GRAIN.foxtail; private bounce = 0; private last = { x: 0, y: 0 };
  private slow = 0; private dpr = 2; private calm = false;
  private css = { w: 1, h: 1 };

  constructor(private canvas: HTMLCanvasElement, mapCanvas: HTMLCanvasElement) {
    this.r = new Renderer(canvas);
    const gl = this.r.gl;
    const one = (g: ReturnType<typeof M.silo>, ...at: Copy[]) => { const m = new Mesh(gl, g, at.length || 1); at.forEach((c) => m.put(c)); this.fixed.push({ mesh: m }); return m; };
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.r.setGround(landMesh(), paintMap(mapCanvas), MAP_BOX);

    for (const c of CROP_IDS) this.crops[c] = [1, 2].map((s) => new Mesh(gl, M.cropClump(c, s), 200));
    this.stubs = new Mesh(gl, M.stubble(), 420, false);
    this.signs = new Mesh(gl, M.signBoard(), FIELDS.length);
    this.rails = new Mesh(gl, M.fence(CELL), 40 * FIELDS.length);
    const f0 = FIELDS[0];
    one(M.fieldBed(f0.cols * CELL, f0.rows * CELL, f0.rows), ...FIELDS.map((f) => ({ x: f.x, z: f.y })));

    this.body = new Mesh(gl, M.harvesterBody()).put({ x: 0, z: 0 });
    this.bigWheel = new Mesh(gl, M.wheel(9.5, 7)).put({ x: 0, z: 0 });
    this.smallWheel = new Mesh(gl, M.wheel(6.2, 5)).put({ x: 0, z: 0 });
    this.heap = new Mesh(gl, M.grainHeap());

    const S = Object.fromEntries(SOLIDS.map((s) => [s.id, s]));
    one(M.millTower(), { x: S.mill.x, z: S.mill.y });
    this.sails = new Mesh(gl, M.millSails()).put({ x: 0, z: 0 });
    one(M.silo(), { x: S.silo.x, z: S.silo.y });
    one(M.house(), { x: S.house.x, z: S.house.y });
    one(M.well(), { x: S.well.x, z: S.well.y });
    one(M.cart(), { x: 745, z: -46, yaw: 0.3 });
    one(M.sack(), { x: 657, z: 128 }, { x: 669, z: 136, yaw: 1 }, { x: 662, z: 142, yaw: 2, size: 0.9 }, { x: 541, z: 132, yaw: 3 }, { x: 531, z: 126, yaw: 4, size: 0.95 });
    one(M.hayBale(), { x: 60, z: -38, yaw: 0.4 }, { x: 84, z: -44, yaw: 1.2 }, { x: 1130, z: -40, yaw: 2 }, { x: 1106, z: -46, yaw: 0.2 }, { x: 1244, z: 400, yaw: 1.4 }, { x: -42, z: 420, yaw: 0.8 }, { x: -46, z: 446, yaw: 1.9 });
    one(M.scarecrow(), { x: 92, z: 104, yaw: 0.2, size: 1.15 }, { x: 1082, z: 452, yaw: -0.3, size: 1.15 });
    one(M.cow(), { x: 900, z: -92, y: landHeight(900, -92), yaw: 0.5 }, { x: 990, z: -112, y: landHeight(990, -112), yaw: 2.6, size: 0.95 }, { x: -118, z: 250, y: landHeight(-118, 250), yaw: 1.2 }, { x: 1322, z: 560, y: landHeight(1322, 560), yaw: 2.2 });
    this.scatter(one);

    const pond = new Mesh(gl, drum(1, 0.02, "#3f9fbd", 40, 1, MAT.water), 1, false).put({ x: 0, z: 0 });
    this.fixed.push({ mesh: pond, at: new Float32Array([POND.rx * 1.1, 0, 0, 0, 0, 1, 0, 0, 0, 0, POND.rz * 1.1, 0, POND.x, -3.4, POND.z, 1]) });
    this.ducks = new Mesh(gl, M.duck(), 4, false);
    this.hens = new Mesh(gl, M.hen(), 6);
    this.birds = new Mesh(gl, M.bird(), 7);
    this.meshes = { chip: new Mesh(gl, M.chip(), 260), puff: new Mesh(gl, M.puff(), 120, false), coin: new Mesh(gl, M.coin(), 60) };
    this.trackMesh = new Mesh(gl, box(4.8, 0.1, 5.4, "#6b4526", 0.04), 300, false);
  }

  /** Trees, bushes, grass and flowers: the same places every visit, never where you drive. */
  private scatter(one: (g: ReturnType<typeof M.silo>, ...at: Copy[]) => Mesh) {
    const rnd = seeded(2026);
    const outside = (gap: number, reach: number): Copy => {
      for (let k = 0; k < 60; k++) {
        const x = lerp(-reach, WORLD_W + reach, rnd()), z = lerp(-reach, WORLD_H + reach * 0.7, rnd());
        const far = x < -gap || x > WORLD_W + gap || z < -gap || z > WORLD_H + gap * 1.5;
        const wet = Math.hypot((x - POND.x) / (POND.rx + 26), (z - POND.z) / (POND.rz + 26)) < 1, cart = Math.hypot(x - 745, z + 46) < 60;
        if (far && !wet && !cart) return { x, z, y: landHeight(x, z) - 0.6, yaw: rnd() * 6.3, size: 0.82 + rnd() * 0.42 };
      }
      return { x: -500, z: -500 };
    };
    const many = (n: number, gap: number, reach: number, extra: Partial<Copy> = {}) => Array.from({ length: n }, () => ({ ...outside(gap, reach), ...extra }));
    one(M.coconutPalm(1), { x: 205, z: -92, yaw: 2.6 }, { x: 452, z: -126, yaw: 0.4, size: 1.1 }, ...many(20, 62, 520, { sway: 0.05 }));
    one(M.coconutPalm(2), { x: 232, z: -180, yaw: 1.2, size: 1.1, y: landHeight(232, -180) }, ...many(16, 62, 480, { sway: 0.05 }));
    one(M.shadeTree(1), { x: 640, z: -70, size: 1.1 }, ...many(38, 85, 760));
    one(M.shadeTree(2), { x: 1010, z: -66 }, ...many(38, 85, 760));
    one(M.bananaPlant(1), { x: 512, z: -44, size: 1.1 }, { x: 536, z: -58, yaw: 2 }, { x: 420, z: -52, yaw: 1 }, ...many(16, 50, 260, { sway: 0.2 }));
    one(M.bush(1), ...many(40, 38, 420)); one(M.bush(2), ...many(40, 38, 420));
    one(M.rock(1), ...many(26, 30, 420), { x: 250, z: -58, size: 0.8 }, { x: 420, z: -84, size: 1.1 });
    // Low plants may grow inside the farm too, away from fields, roads and the yard.
    const roadZ = [MILL.y + MILL.h / 2, ...FIELDS.map((f) => (MILL.y + MILL.h / 2 + f.y + (f.rows * CELL) / 2) / 2 + 40)];
    const open = (): Copy => {
      for (let k = 0; k < 80; k++) {
        const x = lerp(-120, WORLD_W + 120, rnd()), z = lerp(-60, WORLD_H + 110, rnd());
        const field = FIELDS.some((f) => x > f.x - 12 && x < f.x + f.cols * CELL + 12 && z > f.y - 14 && z < f.y + f.rows * CELL + 12);
        const road = roadZ.some((r) => Math.abs(z - r) < 34) || Math.abs(x - 600) < 95 || FIELDS.some((f) => Math.abs(x - f.x - (f.cols * CELL) / 2) < 34);
        const near = SOLIDS.some((s) => Math.hypot(s.x - x, s.y - z) < s.r + 8);
        if (!field && !road && !near) return { x, z, y: landHeight(x, z), yaw: rnd() * 6.3, size: 0.8 + rnd() * 0.6, sway: 3 };
      }
      return { x: -400, z: -400 };
    };
    one(M.grassTuft(), ...Array.from({ length: 520 }, open)).casts = false;
    const petals = ["#ffffff", "#ffd257", "#ff8fb0", "#c79bff"].map(rgb);
    one(M.flower(), ...Array.from({ length: 170 }, (_, k) => ({ ...open(), tint: petals[k % 4], mix: 0.35 }))).casts = false;
    // A rail fence all round the farm, with the posts just outside the driving area.
    const rails: Copy[] = [];
    for (let x = -14; x < WORLD_W + 8; x += CELL) rails.push({ x, z: -14 }, { x, z: WORLD_H + 14 });
    for (let z = -14; z < WORLD_H + 8; z += CELL) rails.push({ x: -14, z, yaw: Math.PI / 2 }, { x: WORLD_W + 14, z, yaw: Math.PI / 2 });
    one(M.fence(CELL), ...rails);
  }

  // ---------------------------------------------------------------- things that happen

  private bit(b: Partial<Bit> & Pick<Bit, "kind" | "x" | "y" | "z" | "tint">) {
    if (this.bits.length > 320) this.bits.shift();
    const life = b.life ?? 0.8;
    this.bits.push({ vx: 0, vy: 0, vz: 0, size: 1, spin: Math.random() * 6, ...b, life, max: life });
  }
  cut(g: Game, crops: CropId[]) {
    const c = cutterAt(g), y = driveHeight(c.x, c.y), r = stat(g.save, "cutter");
    for (const crop of crops.slice(0, 8)) for (let k = 0; k < 4; k++) {
      const side = (Math.random() - 0.5) * 2 * r, a = Math.random() * 6.28, v = 20 + Math.random() * 45;
      const x = c.x - Math.sin(g.angle) * side, z = c.y + Math.cos(g.angle) * side;
      // Some grain flies into the tank, the rest is chaff.
      if (k < 2) this.bit({ kind: "chip", x, y: y + 14 + Math.random() * 10, z, vx: Math.cos(a) * 12, vy: 75 + Math.random() * 30, vz: Math.sin(a) * 12, life: 0.62, size: 1.7, tint: GRAIN[crop], to: true });
      else this.bit({ kind: "chip", x, y: y + 8 + Math.random() * 14, z, vx: Math.cos(a) * v, vy: 40 + Math.random() * 50, vz: Math.sin(a) * v, life: 0.9, size: 1.1 + Math.random(), tint: k === 2 ? rgb("#e8cd7c") : GRAIN[crop] });
    }
    this.bounce = Math.min(1, this.bounce + 0.25);
  }
  sold(coins: number) {
    this.sailSpeed = 7;
    const n = Math.min(40, 10 + Math.round(coins / 3));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.28, v = 25 + Math.random() * 65;
      this.bit({ kind: "coin", x: MILL.x + MILL.w / 2, y: 22, z: MILL.y + 40, vx: Math.cos(a) * v, vy: 110 + Math.random() * 90, vz: Math.abs(Math.sin(a)) * v + 15, life: 1.5, size: 1 + Math.random() * 0.5, tint: [1, 1, 1] });
    }
    for (let k = 0; k < 10; k++) this.bit({ kind: "puff", x: MILL.x + MILL.w / 2 + (Math.random() - 0.5) * 60, y: 6, z: MILL.y + 30, vx: (Math.random() - 0.5) * 50, vy: 22, vz: 20, life: 1, size: 5 + Math.random() * 4, tint: SMOKE });
  }

  // ---------------------------------------------------------------- between the screen and the farm

  /** Where a point of the farm is on the screen, in CSS pixels. */
  toScreen(x: number, y: number, z: number): { x: number; y: number; ok: boolean } {
    const m = this.r.view, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return { x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.css.w, y: (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * this.css.h, ok: w > 0 };
  }
  /** The spot on the ground under a point of the screen. */
  toGround(px: number, py: number): { x: number; y: number } {
    const u = (px / this.css.w) * 2 - 1, v = 1 - (py / this.css.h) * 2, s = Math.sin(TILT), c = Math.cos(TILT);
    const d = [u * this.half.w, -s + v * this.half.h * c, -c - v * this.half.h * s];
    const t = this.eye[1] / Math.max(0.05, -d[1]);
    return { x: this.eye[0] + d[0] * t, y: this.eye[2] + d[2] * t };
  }

  // ---------------------------------------------------------------- every frame

  render(g: Game, clock: number, dt: number, playing: boolean) {
    this.fit(dt);
    const t = this.calm ? 0 : clock, items: Item[] = this.fixed.slice();
    const moved = Math.hypot(g.x - this.last.x, g.y - this.last.y), jumped = moved > 120;
    this.last = { x: g.x, y: g.y };
    this.follow(g, dt, playing);

    this.drawFields(g, items);
    this.drawHarvester(g, items, jumped ? 0 : moved, dt, t);

    this.sailSpeed = lerp(this.sailSpeed, this.calm ? 0.08 : 0.55, Math.min(1, dt * 0.7));
    this.sailTurn += this.sailSpeed * dt;
    const mill = SOLIDS[0];
    items.push({ mesh: this.sails, at: pose(mill.x + M.MILL_HUB[0], M.MILL_HUB[1], mill.y + M.MILL_HUB[2] + 6, 0, -this.sailTurn) });
    this.drawAnimals(items, t);
    this.drawBits(g, items, dt);

    const day = lightAt(g.phase === "summary" ? 1 : g.dayTime / DAY_SECONDS), d = this.cam.dist;
    const look: Look = {
      eye: this.eye, target: [this.cam.x, 0, this.cam.z], fov: FOV, time: t, ...day, hazeAt: [d * 1.25, d * 2.9],
      push: [g.x + Math.cos(g.angle) * 8, g.y + Math.sin(g.angle) * 8, 40], yard: [MILL.x + MILL.w / 2, MILL.y + MILL.h / 2, MILL.w / 2 + 4, MILL.h / 2 + 4],
      glow: basketCount(g.basket) > 0 ? 0.55 + 0.35 * Math.sin(clock * 4) : 0, shadowHalf: Math.min(620, Math.max(330, this.half.w * d * 1.25)),
    };
    this.r.render(items, look);
  }

  /** Matches the drawing size to the screen, and draws fewer pixels when the device can't keep up. */
  private fit(dt: number) {
    const c = this.canvas, w = c.clientWidth || 1, h = c.clientHeight || 1;
    this.css = { w, h };
    this.slow = dt > 0.03 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow > 45 && dt < 0.4) {
      this.slow = 0;
      if (this.dpr > 0.8) this.dpr = Math.max(0.75, Math.min(this.dpr, window.devicePixelRatio || 1) * 0.75);
      else this.r.shadows = false;
    }
    const k = Math.min(this.dpr, window.devicePixelRatio || 1), pw = Math.round(w * k), ph = Math.round(h * k);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
  }

  private follow(g: Game, dt: number, playing: boolean) {
    const aspect = this.css.w / this.css.h, half = Math.tan(FOV / 2);
    this.half = { w: half * aspect, h: half };
    // Show about 580 units across on a computer and at least 330 on a tall phone.
    const across = Math.min(580, Math.max(330, this.css.w * 0.74));
    const c = this.cam, ease = c.ready ? 1 - Math.exp(-dt * 4.5) : 1;
    c.zoom = lerp(c.zoom, playing ? 1 : 1.28, c.ready ? 1 - Math.exp(-dt * 1.8) : 1);
    c.dist = Math.max(across / 2 / this.half.w, 430) * c.zoom;
    const mw = Math.min(WORLD_W / 2, this.half.w * c.dist * 0.72), mh = Math.min(WORLD_H / 2, this.half.h * c.dist * 0.8);
    const ahead = g.moving ? 34 : 0;
    const tx = Math.min(WORLD_W - mw, Math.max(mw, g.x + Math.cos(g.angle) * ahead)), tz = Math.min(WORLD_H - mh, Math.max(mh * 0.7, g.y + Math.sin(g.angle) * ahead - 14));
    c.x = lerp(c.x, tx, ease); c.z = lerp(c.z, tz, ease); c.ready = true;
    this.eye = [c.x, Math.sin(TILT) * c.dist, c.z + Math.cos(TILT) * c.dist];
  }

  private drawFields(g: Game, items: Item[]) {
    for (const c of CROP_IDS) this.crops[c].forEach((m) => m.clear());
    this.stubs.clear(); this.signs.clear(); this.rails.clear();
    const reach = this.half.w * this.cam.dist * 1.7 + 150;
    for (const p of g.patches) {
      const f = p.field, w = f.cols * CELL, h = f.rows * CELL, owned = g.save.owned.includes(f.id);
      if (Math.abs(f.x + w / 2 - this.cam.x) > reach + w / 2) continue;
      for (let i = 0; i < p.grownAt.length; i++) {
        const n = i * 7.13 + f.x, j = Math.sin(n) * 43758.5, a = j - Math.floor(j);
        const x = f.x + (i % f.cols) * CELL + CELL / 2 + (a - 0.5) * 5, z = f.y + Math.floor(i / f.cols) * CELL + CELL / 2 + (((a * 7) % 1) - 0.5) * 3;
        const r = owned ? regrowth(p, i, g.time) : 0.62;
        if (owned && r < 0.45) this.stubs.put({ x, y: 2.2, z, yaw: a * 6.28 });
        if (r < 0.06) continue;
        // New shoots are green and small; they turn to the crop's own colours as they ripen.
        const size = r >= 1 ? 1.06 + a * 0.16 : 0.22 + 0.74 * r;
        this.crops[f.crop][i % 2].put({ x, y: 1.6, z, yaw: a * 6.28, size, sway: this.calm ? 0.0001 : 1, tint: owned ? GREEN : FALLOW, mix: owned ? (r >= 1 ? 0 : Math.min(0.85, (1 - r) * 1.5)) : 0.7 });
      }
      if (!owned) {
        this.signs.put({ x: f.x + w / 2, z: f.y + h + 14, size: 1.35 });
        for (let k = 0; k < f.cols; k++) this.rails.put({ x: f.x + k * CELL, z: f.y - 7 }).put({ x: f.x + k * CELL, z: f.y + h + 7 });
        for (let k = 0; k < f.rows; k++) this.rails.put({ x: f.x - 7, z: f.y + k * CELL, yaw: Math.PI / 2 }).put({ x: f.x + w + 7, z: f.y + k * CELL, yaw: Math.PI / 2 });
      }
    }
    for (const c of CROP_IDS) for (const mesh of this.crops[c]) items.push({ mesh });
    items.push({ mesh: this.stubs }, { mesh: this.signs }, { mesh: this.rails });
  }

  private drawHarvester(g: Game, items: Item[], moved: number, dt: number, t: number) {
    const half = stat(g.save, "cutter");
    let h = this.heads.get(half);
    if (!h) { h = { head: new Mesh(this.r.gl, M.cutterHead(half)).put({ x: 0, z: 0 }), reel: new Mesh(this.r.gl, M.reel(half)).put({ x: 0, z: 0 }) }; this.heads.set(half, h); }
    this.roll -= moved / 9.5;
    this.reelTurn -= dt * (g.moving ? 7 : 0.6);
    this.bounce = Math.max(0, this.bounce - dt * 2.5);
    const shake = this.calm ? 0 : g.moving ? Math.sin(t * 34) * 0.28 + Math.sin(t * 13) * 0.3 : Math.sin(t * 26) * 0.1;
    const y = driveHeight(g.x, g.y), base = pose(g.x, y, g.y, g.angle), on = (m: Mat4) => mul(base, m);
    items.push({ mesh: this.body, at: on(pose(0, shake, 0, 0, shake * 0.012)) });
    for (const s of [-1, 1]) items.push({ mesh: this.bigWheel, at: on(pose(6, 9.5, s * 15.5, 0, this.roll)) }, { mesh: this.smallWheel, at: on(pose(-18, 6.2, s * 12.5, 0, this.roll * 1.53)) });
    items.push({ mesh: h.head, at: on(pose(24, 0.4 + shake * 0.5, 0)) }, { mesh: h.reel, at: on(pose(26.5, 10.5 + shake * 0.5, 0, 0, this.reelTurn)) });
    // Grain in the tank rises as the basket fills, in the colour of what is mostly in it.
    const load = basketCount(g.basket), fill = Math.min(1, load / stat(g.save, "basket"));
    this.pile = lerp(this.pile, fill, Math.min(1, dt * 7));
    if (load) { const most = CROP_IDS.reduce((a, c) => (g.basket[c] > g.basket[a] ? c : a)); this.pileTint = blend(this.pileTint, GRAIN[most], Math.min(1, dt * 5)) as V3; }
    if (this.pile > 0.01) {
      this.heap.clear().put({ x: 0, z: 0, tint: this.pileTint, mix: 0.92, tall: 0.45 + this.pile * 0.75 + this.bounce * 0.08 });
      items.push({ mesh: this.heap, at: on(pose(-11.6, 18.6 + this.pile * 7.4 + shake, 0)) });
    }
    // Wheel marks.
    const tr = this.trackAt, lastT = tr[tr.length - 1];
    if (moved && (!lastT || Math.hypot(lastT.x - g.x, lastT.z - g.y) > 4.5)) { tr.push({ x: g.x, z: g.y, yaw: g.angle }); if (tr.length > 150) tr.shift(); }
    this.trackMesh.clear();
    for (const k of tr) for (const s of [-15, 15]) this.trackMesh.put({ x: k.x - Math.sin(k.yaw) * s, y: driveHeight(k.x, k.z) ? -5 : 0.15, z: k.z + Math.cos(k.yaw) * s, yaw: k.yaw });
    items.push({ mesh: this.trackMesh, alpha: 0.16 });
    if (g.moving && Math.random() < dt * 22) {
      const s = Math.random() < 0.5 ? -14 : 14, x = g.x - Math.cos(g.angle) * 24 - Math.sin(g.angle) * s, z = g.y - Math.sin(g.angle) * 24 + Math.cos(g.angle) * s;
      this.bit({ kind: "puff", x, y: 3, z, vx: (Math.random() - 0.5) * 16, vy: 10 + Math.random() * 10, vz: (Math.random() - 0.5) * 16, life: 0.75, size: 3 + Math.random() * 2.6, tint: DUST });
    }
    if (Math.random() < dt * (g.moving ? 7 : 2)) {
      const c = Math.cos(g.angle), s = Math.sin(g.angle);
      this.bit({ kind: "puff", x: g.x - c + 11 * s, y: y + 31, z: g.y - s - 11 * c, vx: 5, vy: 20, vz: -3, life: 0.9, size: 1.7 + Math.random(), tint: SMOKE });
    }
  }

  private drawAnimals(items: Item[], t: number) {
    this.hens.clear();
    const h = SOLIDS.find((s) => s.id === "house")!;
    for (let k = 0; k < 6; k++) {
      // Each hen strolls around its own small loop and stops to peck.
      const a = t * (0.16 + k * 0.02) + k * 2.1, x = h.x - 64 + k * 25 + Math.cos(a) * 11, z = h.y + 62 + (k % 3) * 9 + Math.sin(a) * 8;
      this.hens.put({ x, z, y: Math.abs(Math.sin(t * 7 + k)) * 0.7, yaw: a + Math.PI / 2, size: k === 5 ? 1.15 : 0.95, tint: rgb(["#ffffff", "#c9793e", "#8a4b2a"][k % 3]), mix: k % 3 ? 0.55 : 0 });
    }
    this.ducks.clear();
    for (let k = 0; k < 4; k++) { const a = t * 0.12 + k * 0.5; this.ducks.put({ x: POND.x + Math.cos(a) * 52, y: -3.2 + Math.sin(t * 2 + k) * 0.3, z: POND.z + 8 + Math.sin(a) * 20, yaw: a + Math.PI / 2, size: k ? 0.8 : 1.15 }); }
    this.birds.clear();
    for (let k = 0; k < 7; k++) {
      const row = Math.ceil(k / 2) * (k % 2 ? 1 : -1), x = ((t * 42 + 500) % 2300) - 550 - Math.abs(row) * 20, z = 330 + Math.sin(t * 0.13) * 170 + row * 20;
      this.birds.put({ x, z, y: 150 + Math.sin(t + k) * 4, tall: 0.55 + Math.sin(t * 8 + k * 0.7) * 1.1 });
    }
    items.push({ mesh: this.hens }, { mesh: this.ducks }, { mesh: this.birds });
  }

  private drawBits(g: Game, items: Item[], dt: number) {
    for (const k of ["chip", "puff", "coin"] as const) this.meshes[k].clear();
    const tx = g.x - Math.cos(g.angle) * 11, tz = g.y - Math.sin(g.angle) * 11;
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    for (const b of this.bits) {
      if (b.to) { const k = Math.min(1, dt / Math.max(0.05, b.life)); b.x = lerp(b.x, tx, k); b.z = lerp(b.z, tz, k); }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.kind === "puff") { b.vx *= 1 - dt * 2; b.vz *= 1 - dt * 2; } else b.vy -= 230 * dt;
      if (b.y < 1.2 && b.kind !== "puff") { b.y = 1.2; b.vy = Math.abs(b.vy) * 0.45; b.vx *= 0.6; b.vz *= 0.6; }
      const u = b.life / b.max, size = b.kind === "puff" ? b.size * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.06)) : b.size * Math.min(1, u * 3);
      this.meshes[b.kind].put({ x: b.x, y: b.y, z: b.z, yaw: b.spin + b.life * 9, size: Math.max(0.05, size), tint: b.kind === "coin" ? undefined : b.tint, mix: 0.9 });
    }
    items.push({ mesh: this.meshes.chip }, { mesh: this.meshes.puff, alpha: 0.5 }, { mesh: this.meshes.coin });
  }

  clearTracks() { this.trackAt = []; }
  dispose() { this.r.dispose(); }
}
