import { MAT, ball, box, drum, join, lathe, mixRgb, quad, ribbon, rgb, rod, seeded, surface, tube, type Geo, type V3 } from "./geo";
import type { CropId } from "@/lib/content/milletHarvest";

/** The harvest game's 3D models, all built in code. Sizes are in world units (one crop patch = 24). */

const TAU = Math.PI * 2;
/** Colour that varies a little from corner to corner, which reads as grain, leaves or stone. */
const speckle = (a: string, b: string, seed: number) => { const r = seeded(seed), x = rgb(a), y = rgb(b); return () => mixRgb(x, y, r()); };
const fade = (a: string, b: string) => { const x = rgb(a), y = rgb(b); return (_u: number, v: number) => mixRgb(x, y, Math.min(1, Math.max(0, v))); };

// ---------------------------------------------------------------- millets

export const CROP_LOOK: Record<CropId, { grain: string; dark: string; leaf: string }> = {
  foxtail: { grain: "#f2bd3a", dark: "#c98a1c", leaf: "#a9b04a" },
  ragi: { grain: "#a8492c", dark: "#6e2a1b", leaf: "#7fa045" },
  jowar: { grain: "#f3d596", dark: "#cf9a4e", leaf: "#86a848" },
  bajra: { grain: "#93a07a", dark: "#5f6d50", leaf: "#6f9a45" },
};

/** The seed head of each millet, with the stem's tip at 0,0,0. */
function seedHead(crop: CropId, seed: number): Geo {
  const { grain, dark } = CROP_LOOK[crop], r = seeded(seed);
  if (crop === "foxtail") {
    // A heavy golden tail that hangs over, with fine bristles.
    const path = (t: number): V3 => [t * 8.5 - t * t * 1.5, 5 * t - 9 * t * t, 0];
    const tail = tube(path, (t) => 0.5 + 1.75 * Math.sin(Math.PI * Math.min(1, Math.max(0, t * 0.92 + 0.06))), speckle(dark, grain, seed), 6, 6);
    for (let k = 0; k < 7; k++) {
      const p = path(0.12 + k * 0.13), a = r() * TAU;
      tail.add(ribbon((t) => [p[0] + t * 1.6, p[1] + Math.cos(a) * 3.4 * t, p[2] + Math.sin(a) * 3.4 * t], (t) => 0.22 * (1 - t), [1, 0, 0], "#ffe08a", 1));
    }
    return tail;
  }
  if (crop === "ragi") {
    // Finger millet: short fingers curling in from one point.
    const g = ball(1.1, 0.9, 1.1, dark, 5, 3);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + r() * 0.4, c = Math.cos(a), s = Math.sin(a);
      g.add(tube((t) => { const o = 3.7 * Math.sin(t * 2.5); return [c * o, t * 6.4, s * o]; }, (t) => 1.15 * (1 - 0.45 * t), speckle(dark, grain, seed + k), 4, 3));
    }
    return g;
  }
  if (crop === "jowar") {
    // Sorghum: a full, round head of pale grains.
    const bump = seeded(seed), lumps = Array.from({ length: 80 }, () => 0.88 + bump() * 0.26);
    return surface(9, 7, (u, v) => {
      const a = u * TAU, b = v * Math.PI, l = lumps[(Math.round(u * 9) % 9) + Math.round(v * 7) * 9] ?? 1, w = Math.sin(b) * 3.9 * l * (1.1 - v * 0.35);
      return [Math.cos(a) * w, 4.6 - Math.cos(b) * 5.4, Math.sin(a) * w];
    }, speckle(dark, grain, seed));
  }
  // Pearl millet: a tall upright candle.
  return lathe(7, [[0.5, -0.5], [1.75, 0.8], [1.95, 5], [1.8, 9.5], [1.1, 12.4], [0.1, 13.2]], speckle(dark, grain, seed));
}

const STEM: Record<CropId, { h: number; n: number; r: number }> = {
  foxtail: { h: 20, n: 6, r: 0.42 }, ragi: { h: 15, n: 5, r: 0.5 }, jowar: { h: 26, n: 4, r: 0.75 }, bajra: { h: 21, n: 5, r: 0.6 },
};

/** One patch of ripe millet: a clump of stems with leaves and seed heads. */
export function cropClump(crop: CropId, seed = 1): Geo {
  const r = seeded(seed * 97 + crop.length * 13), g = join(), { h, n, r: thick } = STEM[crop], { leaf } = CROP_LOOK[crop];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU + r(), d = k === 0 ? 1.5 : 5.5 + r() * 3.5;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, hh = h * (0.84 + r() * 0.26), lean = 1.6 + r() * 1.6, turn = r() * TAU;
    const stem = tube((t) => [lean * t * t, hh * t, 0], (t) => thick * (1.15 - 0.45 * t), fade("#5d7a2c", leaf), 3, 2);
    for (let l = 0; l < 2; l++) {
      const from = 0.22 + l * 0.27 + r() * 0.1, la = r() * TAU, c = Math.cos(la), s = Math.sin(la), long = 8 + r() * 3;
      stem.add(ribbon((t) => [lean * from * from + c * long * t, hh * from + 7 * t - 9.5 * t * t, s * long * t], (t) => 1.05 * Math.sin(Math.PI * Math.min(0.98, 0.18 + t * 0.8)), [-s, 0, c], fade("#58802c", leaf), 3));
    }
    g.add(stem.add(seedHead(crop, seed * 31 + k).move(lean, hh, 0)).rotY(turn).move(x, 0, z));
  }
  return g;
}

/** What is left just after cutting. */
export function stubble(): Geo {
  const r = seeded(5), g = join();
  for (let k = 0; k < 9; k++) {
    const a = r() * TAU, d = 2 + r() * 7;
    g.add(rod([0, 0, 0], [(r() - 0.5) * 1.2, 2.6 + r() * 1.8, (r() - 0.5) * 1.2], 0.45, "#d9b765", 4).move(Math.cos(a) * d, 0, Math.sin(a) * d));
  }
  return g;
}

/** Ploughed soil with a ridge under every crop row and a low timber edge. */
export function fieldBed(w: number, d: number, rows: number): Geo {
  const soil = surface(1, rows * 6, (u, v) => [u * w, 1.7 - 1.5 * Math.cos(v * rows * TAU), v * d], (_u, v) => mixRgb(rgb("#5f3a22"), rgb("#94613c"), 0.5 - 0.5 * Math.cos(v * rows * TAU)));
  const edge = "#a8763f", g = join(soil);
  g.add(box(w + 8, 4, 3, edge, 1).move(w / 2, 1.6, -2.5), box(w + 8, 4, 3, edge, 1).move(w / 2, 1.6, d + 2.5));
  g.add(box(3, 4, d + 4, edge, 1).move(-2.5, 1.6, d / 2), box(3, 4, d + 4, edge, 1).move(w + 2.5, 1.6, d / 2));
  return g;
}

// ---------------------------------------------------------------- harvester (faces +x, wheels on y = 0)

const RED = "#e2502a", RED_DARK = "#b53718", CREAM = "#fff0d0", STEEL = "#8d949b", YELLOW = "#ffc233";

export function harvesterBody(): Geo {
  const g = join(
    box(37, 11, 23, RED, 3, MAT.gloss).move(-5, 13.5, 0),
    box(35, 3, 23.8, CREAM, 1, MAT.gloss).move(-5, 13, 0),
    box(34, 4, 17, "#3c4046", 1).move(-4, 7, 0),
    // Sloping back with vents.
    box(9, 8, 20, RED_DARK, 2.5, MAT.gloss).rotZ(-0.35).move(-23, 13, 0),
    // Neck that feeds the cutter.
    box(16, 6, 11, RED_DARK, 1.5, MAT.gloss).rotZ(-0.42).move(15, 9, 0),
  );
  for (let k = 0; k < 4; k++) g.add(box(1, 0.9, 12, "#2e3136", 0.3).move(-26.6 + k * 0.7, 10.5 + k * 1.9, 0));
  // Grain tank: four flared walls, open on top.
  const T = 20, wall = (a: V3, b: V3, c: V3, d: V3) => join(quad(a, b, c, d, YELLOW, MAT.gloss));
  const lo = { x0: -21, x1: -2, z: 9.5 }, hi = { x0: -23.5, x1: 0, z: 12.5 }, H = 28;
  g.add(
    wall([lo.x0, T, lo.z], [lo.x1, T, lo.z], [hi.x1, H, hi.z], [hi.x0, H, hi.z]), wall([lo.x0, T, -lo.z], [lo.x1, T, -lo.z], [hi.x1, H, -hi.z], [hi.x0, H, -hi.z]),
    wall([lo.x0, T, -lo.z], [lo.x0, T, lo.z], [hi.x0, H, hi.z], [hi.x0, H, -hi.z]), wall([lo.x1, T, -lo.z], [lo.x1, T, lo.z], [hi.x1, H, hi.z], [hi.x1, H, -hi.z]),
    box(24.5, 1.5, 1.5, "#e09a14", 0.5, MAT.gloss).move(-11.75, H, hi.z), box(24.5, 1.5, 1.5, "#e09a14", 0.5, MAT.gloss).move(-11.75, H, -hi.z),
    box(1.5, 1.5, 26, "#e09a14", 0.5, MAT.gloss).move(hi.x0, H, 0), box(1.5, 1.5, 26, "#e09a14", 0.5, MAT.gloss).move(hi.x1, H, 0),
    box(19, 1, 19, "#7a4a1c", 0.3).move(-11.5, 20, 0),
  );
  // Driver's place: floor, seat, wheel, posts and a sun roof.
  g.add(box(13, 2, 19, "#3c4046", 0.6).move(7, 19.5, 0), box(4, 4, 7, "#6b3b22", 1).move(3.5, 22, 0));
  for (const z of [-8, 8]) g.add(rod([12, 20, z], [11, 40, z], 0.6, CREAM, 6, MAT.gloss), rod([2.2, 20, z], [2.2, 40, z], 0.6, CREAM, 6, MAT.gloss));
  g.add(box(14, 2.2, 20, CREAM, 1.1, MAT.gloss).move(6.5, 41, 0), box(9, 1.4, 15, RED, 0.7, MAT.gloss).move(6.5, 42.4, 0));
  g.add(rod([9.5, 20, 0], [8, 26, 0], 0.5, "#2e3136"), lathe(12, [[2.6, 0], [2.9, 0.4], [2.6, 0.8]], "#22252a").rotZ(0.5).move(7.8, 26, 0));
  // Farmer with a white shirt and a red turban.
  g.add(
    ball(2.6, 3.6, 3.1, "#fbf7ec", 8, 6).move(4.4, 26, 0), ball(1.9, 2.1, 1.9, "#8d5a3a", 8, 6).move(5, 31.4, 0),
    ball(2.4, 1.4, 2.4, "#d9382b", 8, 5).move(4.8, 33.2, 0), ball(1, 0.9, 1, "#f0a02c", 6, 4).move(6.2, 33.6, 0),
    rod([4.8, 27.6, 2.6], [8, 26.6, 1.8], 0.75, "#fbf7ec", 5), rod([4.8, 27.6, -2.6], [8, 26.6, -1.8], 0.75, "#fbf7ec", 5),
  );
  // Exhaust, lamps, unloading arm and a little ladder.
  g.add(drum(1, 9, STEEL, 8, 1, MAT.gloss).move(-1, 19, -11), drum(1.4, 2.4, "#4a4f55", 8, 1.2).move(-1, 27.6, -11));
  for (const z of [-7.5, 7.5]) g.add(ball(1.5, 1.5, 1.5, "#fff3b8", 7, 5, MAT.glow).move(13.4, 17, z));
  g.add(tube((t) => [-19 - t * 9, 22 + Math.sin(t * 2.6) * 9, 13 + t * 3], () => 1.7, YELLOW, 8, 6, MAT.gloss));
  for (let k = 0; k < 3; k++) g.add(box(4, 0.8, 2.6, STEEL, 0.3, MAT.gloss).move(6, 8 + k * 4, 12.4));
  return g;
}

/** A tyre on its axle (turns about z), centred on 0,0,0. */
export function wheel(r: number, w: number): Geo {
  const g = join(
    lathe(18, [[r * 0.62, -w / 2], [r * 0.95, -w / 2], [r, -w / 3], [r, w / 3], [r * 0.95, w / 2], [r * 0.62, w / 2]], "#2a2623"),
    drum(r * 0.64, w * 0.8, YELLOW, 14, r * 0.64, MAT.gloss).move(0, -w * 0.4, 0), drum(r * 0.24, w * 1.06, RED, 8, r * 0.24, MAT.gloss).move(0, -w * 0.53, 0),
  );
  for (let k = 0; k < 14; k++) g.add(box(1.5, w * 0.94, 1.3, "#1c1917", 0.3).move(r, 0, 0).rotY((k / 14) * TAU));
  for (let k = 0; k < 5; k++) g.add(ball(r * 0.1, w * 0.46, r * 0.1, "#b9780c", 5, 4).move(r * 0.44, 0, 0).rotY((k / 5) * TAU));
  return g.rotX(Math.PI / 2);
}

/** The cutter in front, as wide as the cutting circle. */
export function cutterHead(half: number): Geo {
  const w = half * 2;
  const g = join(
    box(9, 2, w, RED_DARK, 0.8, MAT.gloss).move(0, 2.6, 0), box(2, 9, w, RED, 0.8, MAT.gloss).move(-5, 6.4, 0),
    tube((t) => [-1.4, 4.8, (t - 0.5) * (w - 2)], () => 1.7, STEEL, 8, 1, MAT.gloss),
  );
  for (const s of [-1, 1]) g.add(box(15, 8, 1.6, RED, 0.7, MAT.gloss).move(1.5, 5.4, s * half), lathe(8, [[1.4, 0], [0.1, 6]], YELLOW, MAT.gloss).rotZ(-Math.PI / 2).move(8.6, 3, s * half));
  const teeth = Math.round(w / 3.4);
  for (let k = 0; k < teeth; k++) g.add(lathe(4, [[0.75, 0], [0.05, 4]], "#d7dce0", MAT.gloss).rotZ(-Math.PI / 2).move(4.4, 2.4, (k + 0.5) * (w / teeth) - half));
  return g;
}
/** The turning reel above the cutter (turns about z). */
export function reel(half: number): Geo {
  const w = half * 2 - 3, g = join(rod([0, 0, -w / 2], [0, 0, w / 2], 0.8, STEEL, 6, MAT.gloss));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    const bat = join(box(1, 2.2, w, YELLOW, 0.4, MAT.gloss).move(6, 0, 0));
    for (const z of [-w / 2 + 0.6, 0, w / 2 - 0.6]) bat.add(rod([0, 0, z], [6, 0, z], 0.4, "#c98a1c", 4));
    g.add(bat.rotZ(a));
  }
  return g;
}
/** Heap of grain in the tank; white, so it can be tinted with the crop's colour. */
export const grainHeap = () => surface(14, 6, (u, v) => {
  const a = u * TAU, k = 1 - v, c = Math.cos(a), s = Math.sin(a), sq = 1 / Math.max(Math.abs(c), Math.abs(s)) ** 0.75;
  return [c * sq * 9.6 * k, 7 * (1 - k * k) + 0.4 * Math.sin(u * 40) * k, s * sq * 9.6 * k];
}, speckle("#d8d0c0", "#ffffff", 9));

// ---------------------------------------------------------------- the village

/** Mill tower. The sails are a separate model that turns at MILL_HUB. */
export const MILL_HUB: V3 = [0, 92, 33];
export function millTower(): Geo {
  const g = join(
    lathe(20, [[47, 0], [47, 5], [43, 6]], speckle("#a89a86", "#c9bda8", 3)),
    lathe(20, [[40, 5], [38, 24], [35, 46], [31, 68], [28, 82]], speckle("#f3e4c6", "#fff6e2", 4)),
    lathe(20, [[39.4, 24], [40.4, 25.5], [39.4, 28]], "#c65a34"), lathe(20, [[32.8, 66], [33.6, 67.5], [32.4, 70]], "#c65a34"),
    lathe(20, [[33.5, 80], [35.5, 82], [33, 85]], "#8a4a28"),
    lathe(20, [[35, 83], [25, 98], [11, 110], [1.5, 117]], (u, v) => mixRgb(rgb("#a83c20"), rgb("#de6b3c"), (Math.round(u * 20) % 2) * 0.6 + v * 0.4)),
    ball(2.6, 3.4, 2.6, "#ffc233", 8, 6, MAT.gloss).move(0, 119, 0),
  );
  // Door, windows and the axle block.
  g.add(box(19, 27, 4, "#8a4a28", 1.5).move(0, 18, 38.4), box(14, 23, 4, "#2f7f8c", 1).move(0, 17, 39.6), ball(1, 1, 1, "#ffc233", 6, 5, MAT.gloss).move(4.4, 17, 42));
  g.add(box(25, 3, 9, "#de6b3c", 1).rotX(0.35).move(0, 33.5, 41));
  for (const [a, y] of [[-0.75, 48], [0.75, 48]] as const) {
    g.add(join(box(10, 13, 3, "#8a4a28", 1), box(7, 10, 3, "#ffdf8e", 0.6, MAT.glow).move(0, 0, 0.6), box(0.9, 10, 3.6, "#8a4a28", 0.2).move(0, 0, 0.7), box(7, 0.9, 3.6, "#8a4a28", 0.2).move(0, 0, 0.7)).move(0, y, 34.6).rotY(a));
  }
  g.add(drum(4, 14, "#6e3d22", 10).rotX(Math.PI / 2).move(0, MILL_HUB[1], 20));
  return g;
}
/** Four cloth sails on wooden frames (turn about z). */
export function millSails(): Geo {
  const g = join(drum(5.4, 5, "#b5481f", 12, 4).rotX(Math.PI / 2), ball(2.4, 2.4, 2.4, "#ffc233", 8, 6, MAT.gloss).move(0, 0, 6));
  for (let k = 0; k < 4; k++) {
    const arm = join(box(3, 58, 2.4, "#7d4a28", 0.6).move(0, 31, 1));
    for (let j = 0; j < 7; j++) arm.add(box(13, 1, 1.2, "#99623a", 0.3).move(6.5, 14 + j * 7.4, 1));
    arm.add(box(1.2, 46, 1.2, "#99623a", 0.3).move(13, 36.4, 1));
    arm.add(surface(3, 5, (u, v) => [1.6 + u * 11, 14.5 + v * 43.6, 2.4 + Math.sin(u * Math.PI) * 1.8], (_u, v) => rgb(Math.round(v * 5) % 2 ? "#fff4dc" : "#f7d9a0")));
    g.add(arm.rotZ((k / 4) * TAU));
  }
  return g;
}

export function silo(): Geo {
  const g = join(drum(23, 4, "#b8ab96", 18), lathe(18, [[20, 4], [20, 54]], (u) => mixRgb(rgb("#cfd6d8"), rgb("#eef2f1"), Math.round(u * 18) % 2), MAT.gloss), lathe(18, [[22, 53], [12, 64], [2, 69]], "#d9562f", MAT.gloss));
  for (let k = 0; k < 4; k++) g.add(lathe(18, [[20.2, 0], [21, 1], [20.2, 2]], "#a7b0b3", MAT.gloss).move(0, 14 + k * 11, 0));
  for (const x of [-2.4, 2.4]) g.add(rod([x, 4, 21], [x, 54, 21], 0.5, "#6d767a", 4));
  for (let k = 0; k < 9; k++) g.add(rod([-2.4, 9 + k * 5, 21], [2.4, 9 + k * 5, 21], 0.4, "#6d767a", 4));
  return g;
}

/** Whitewashed village house with a red tiled roof and a shaded front. */
export function house(): Geo {
  const g = join(box(76, 5, 58, "#c96b43", 1).move(0, 2.5, 4), box(66, 30, 38, "#fff3dc", 1.2).move(0, 19, -4), box(66.6, 5, 38.6, "#3d95a0", 1).move(0, 8, -4));
  // Tiled roof in ridges: two long slopes and the gable ends.
  const slope = (s: number) => surface(24, 5, (u, v) => [(u - 0.5) * 84, 56 - v * 27 + Math.abs(Math.sin(u * 24 * Math.PI / 2)) * 1.4, -4 + s * v * (s > 0 ? 40 : 28)], (u, v) => mixRgb(rgb("#b5441f"), rgb("#ea7c49"), ((Math.round(u * 24) * 7 + Math.round(v * 5) * 3) % 5) / 5));
  g.add(slope(1), slope(-1), tube((t) => [(t - 0.5) * 85, 56.5, -4], () => 2, "#9d3818", 6, 1));
  for (const s of [-1, 1]) g.add(quad([s * 33, 33, -23], [s * 33, 33, 15], [s * 33, 55, -4], [s * 33, 55, -4], "#fbe6c2"));
  for (const x of [-30, -11, 11, 30]) g.add(drum(1.7, 27, "#8a4a28", 8).move(x, 5, 29), box(4.6, 2.4, 4.6, "#6e3d22", 0.6).move(x, 6, 29));
  g.add(box(13, 23, 2, "#8a4a28", 0.8).move(0, 16.5, 15.4), box(10, 21, 2, "#2f7f8c", 0.6).move(0, 15.5, 16));
  for (const x of [-21, 21]) g.add(box(12, 12, 2, "#8a4a28", 0.8).move(x, 21, 15.4), box(9, 9, 2, "#ffdf8e", 0.5, MAT.glow).move(x, 21, 15.8), box(1, 9, 2.4, "#8a4a28", 0.2).move(x, 21, 16));
  // Clay pots by the door.
  for (const [x, s] of [[-10, 1], [10.5, 0.8]] as const) g.add(lathe(10, [[1.6, 0], [3.6, 2.4], [3.4, 5], [1.7, 6.6], [2.3, 7.6]], "#c4602f").scale(s).move(x, 5, 24));
  return g;
}

export function sack(paint = "#d9b981"): Geo {
  return join(lathe(9, [[0.5, 0], [4.8, 0.6], [5.4, 4], [4.6, 8.4], [1.7, 10.2], [2.7, 12]], speckle("#c9a567", paint, 8)), lathe(9, [[1.9, 9.8], [2.2, 10.2], [1.9, 10.6]], "#b5481f"));
}
export function hayBale(): Geo {
  const side = (y: number) => surface(14, 4, (u, v) => [Math.cos(u * TAU) * 9 * v, y + Math.sin(v * 25) * 0.25, Math.sin(u * TAU) * 9 * v], speckle("#c9982f", "#f2cc62", 6));
  return join(lathe(14, [[8.4, -7], [9, -6], [9, 6], [8.4, 7]], speckle("#d5a53a", "#f4d06a", 7)), side(-7), side(7), lathe(14, [[9.1, -3.4], [9.3, -3], [9.1, -2.6]], "#b5481f"), lathe(14, [[9.1, 2.6], [9.3, 3], [9.1, 3.4]], "#b5481f")).rotX(Math.PI / 2).move(0, 9, 0);
}
/** A bullock cart loaded with sacks. */
export function cart(): Geo {
  const wood = "#9a5f33", g = join(box(34, 2, 20, wood, 0.6).move(0, 12, 0));
  for (const s of [-1, 1]) {
    g.add(box(34, 1.6, 1.4, "#7d4a28", 0.4).move(0, 18, s * 10));
    for (let k = 0; k < 5; k++) g.add(rod([-15 + k * 7.5, 12, s * 10], [-15 + k * 7.5, 18, s * 10], 0.6, wood, 4));
    const w = join(tube((t) => [Math.cos(t * TAU) * 10, Math.sin(t * TAU) * 10, 0], () => 1.1, "#6e3d22", 5, 18), ball(2, 2, 1.6, "#b5481f", 7, 5));
    for (let k = 0; k < 8; k++) w.add(rod([0, 0, 0], [Math.cos((k / 8) * TAU) * 10, Math.sin((k / 8) * TAU) * 10, 0], 0.55, wood, 4));
    g.add(w.move(0, 10.6, s * 13));
  }
  g.add(rod([16, 11.5, 0], [42, 5, 0], 1.1, wood, 6), rod([42, 6, -9], [42, 6, 9], 1, "#7d4a28", 6));
  return g.add(sack().move(-9, 13, -3), sack("#e6cc98").move(0, 13, 3), sack().move(8, 13, -4), sack("#e6cc98").rotZ(1.3).move(4, 24, 0));
}
export function well(): Geo {
  const g = join(lathe(16, [[14, 0], [14, 11], [11.4, 11], [11.4, 2]], speckle("#a3917a", "#cdbfa8", 12)), drum(11.4, 0.5, "#3b9fc0", 16, 11.4, MAT.water).move(0, 6, 0));
  for (const x of [-12.6, 12.6]) g.add(rod([x, 0, 0], [x, 32, 0], 1.2, "#7d4a28"));
  g.add(rod([-12.6, 25, 0], [12.6, 25, 0], 1.4, "#99623a", 7), rod([0, 25, 0], [0, 14, 0], 0.35, "#e8d8b0", 4), drum(2.6, 5, "#c4602f", 9, 3.2).move(0, 9.6, 0));
  for (const s of [-1, 1]) g.add(quad([-17, 40, 0], [17, 40, 0], [17, 30, s * 12], [-17, 30, s * 12], "#d9623a"));
  return g;
}
export function scarecrow(): Geo {
  return join(
    rod([0, 0, 0], [0, 27, 0], 0.9, "#7d4a28"), rod([-11, 21, 0], [11, 21, 0], 0.7, "#7d4a28"), lathe(8, [[5.6, 9], [4.4, 16], [3.4, 23], [1, 24.5]], "#3d95a0"),
    rod([-10, 21, 0], [10, 21, 0], 1.7, "#3d95a0"), ball(3.2, 3.6, 3.2, "#f0d59a", 9, 7).move(0, 27.4, 0), lathe(12, [[7, 29], [3.4, 30], [2.8, 33.4], [0.2, 34.4]], "#e0a93a"),
    ball(0.5, 0.5, 0.4, "#2a2623", 5, 4).move(-1.2, 28, 3), ball(0.5, 0.5, 0.4, "#2a2623", 5, 4).move(1.2, 28, 3),
  );
}
/** One length of rail fence along +x. */
export function fence(len = 24): Geo {
  return join(box(2.6, 14, 2.6, "#a8713f", 0.7).move(0, 7, 0), box(len, 2, 1.2, "#c98f56", 0.4).move(len / 2, 10.6, 0), box(len, 2, 1.2, "#c98f56", 0.4).move(len / 2, 5.6, 0));
}
/** Board that stands on a field that is not yours yet. */
export function signBoard(): Geo {
  return join(rod([-11, 0, 0], [-11, 24, 0], 1.2, "#7d4a28"), rod([11, 0, 0], [11, 24, 0], 1.2, "#7d4a28"), box(32, 15, 2.4, "#c98f56", 1).move(0, 20, 0), box(28, 11, 2.6, "#fff0d0", 0.8).move(0, 20, 0.4),
    box(8, 6.4, 2, "#e0a02c", 1, MAT.gloss).move(0, 18.4, 2), tube((t) => [Math.cos(t * Math.PI) * 2.6, 21 + Math.sin(t * Math.PI) * 3.4, 2], () => 0.7, "#8d949b", 5, 7, MAT.gloss));
}

// ---------------------------------------------------------------- plants and animals

export function coconutPalm(seed = 1): Geo {
  const r = seeded(seed * 71), h = 78 + r() * 20, bend = 12 + r() * 12;
  const g = tube((t) => [bend * t * t, h * t, 0], (t) => 3.5 - 1.5 * t + (Math.round(t * 12) % 2) * 0.3, (_u, v) => rgb(Math.round(v * 12) % 2 ? "#8d6f50" : "#b08e68"), 7, 12);
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * TAU + r() * 0.3, c = Math.cos(a), s = Math.sin(a), long = 36 + r() * 8, up = 12 + r() * 15;
    const mid = (t: number): V3 => [bend + c * long * t, h + up * t - (up + 24) * t * t, s * long * t];
    for (const side of [-1, 1]) for (let j = 0; j < 8; j++) {
      // Leaflets hang from the rib, longest in the middle.
      const t0 = 0.1 + j * 0.112, p = mid(t0), l = 10.5 * Math.sin(Math.PI * Math.min(0.97, t0 * 0.8 + 0.2));
      g.add(ribbon((t) => [p[0] + (c * 0.55 - s * side) * l * t, p[1] - 4.8 * t * t, p[2] + (s * 0.55 + c * side) * l * t], (t) => 1.7 * (1 - t * 0.85), [c, 0, s], fade("#3f7d2c", j % 2 ? "#8fc04a" : "#74ad3e"), 2));
    }
    g.add(tube(mid, (t) => 0.8 * (1 - t * 0.7), "#a4b558", 3, 5));
  }
  for (let k = 0; k < 5; k++) g.add(ball(3, 3.5, 3, k % 2 ? "#9a7a2e" : "#7ba63c", 7, 5).move(bend + Math.cos(k * 1.26) * 4.2, h - 3.4, Math.sin(k * 1.26) * 4.2));
  return g;
}

/** A full, rounded shade tree (mango or neem). */
export function shadeTree(seed = 1): Geo {
  const r = seeded(seed * 53), g = tube((t) => [Math.sin(t * 2) * 2, 34 * t, 0], (t) => 5 - 2 * t, fade("#6b4a32", "#8b6546"), 8, 4);
  const puffs: [number, number, number, number][] = [[0, 50, 0, 23], [-17, 42, 6, 16], [17, 43, 3, 17], [3, 42, 17, 16], [-4, 44, -16, 16], [6, 66, 2, 15]];
  for (const [x, y, z, s] of puffs) {
    const bump = Array.from({ length: 120 }, () => 0.86 + r() * 0.26);
    g.add(surface(11, 8, (u, v) => {
      const a = u * TAU, b = v * Math.PI, k = s * (bump[(Math.round(u * 11) % 11) + Math.round(v * 8) * 11] ?? 1);
      return [x + Math.cos(a) * Math.sin(b) * k, y - Math.cos(b) * k * 0.86, z + Math.sin(a) * Math.sin(b) * k];
    }, (_u, v) => mixRgb(rgb("#33692a"), rgb("#8cc152"), Math.min(1, v * 0.8 + r() * 0.24))));
  }
  return g;
}
export function bananaPlant(seed = 1): Geo {
  const r = seeded(seed * 19), g = drum(3, 24, "#a5b860", 8, 2);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + r() * 0.5, c = Math.cos(a), s = Math.sin(a), long = 22 + r() * 8, up = 18 + r() * 8;
    g.add(ribbon((t) => [c * long * t, 23 + up * t - (up + 13) * t * t, s * long * t], (t) => 4.4 * Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.85)), [-s, 0, c], fade("#4f9433", "#a3d15a"), 5));
  }
  return g;
}
export function bush(seed = 1): Geo {
  const r = seeded(seed * 29), g = join();
  for (let k = 0; k < 4; k++) g.add(ball(6 + r() * 4, 5 + r() * 3, 6 + r() * 4, speckle("#3f7a2e", "#86bd4d", seed + k), 8, 6).move((r() - 0.5) * 13, 4.5, (r() - 0.5) * 13));
  for (let k = 0; k < 7; k++) g.add(ball(1.2, 1.2, 1.2, k % 2 ? "#ff7da2" : "#ffd257", 5, 4).move((r() - 0.5) * 18, 8 + r() * 4, 3 + r() * 7));
  return g;
}
export function grassTuft(): Geo {
  const g = join(), r = seeded(3);
  for (let k = 0; k < 7; k++) {
    const a = r() * TAU, c = Math.cos(a), s = Math.sin(a), h = 5 + r() * 4;
    g.add(ribbon((t) => [c * (1 + 3 * t * t), h * t, s * (1 + 3 * t * t)], (t) => 0.75 * (1 - t * 0.9), [-s, 0, c], fade("#5c9238", "#b2d765"), 2));
  }
  return g;
}
/** Small flower with white petals, so it can be tinted. */
export function flower(): Geo {
  const g = join(rod([0, 0, 0], [0, 6, 0], 0.35, "#5c9238", 3), ball(1, 0.8, 1, "#ffc233", 6, 4).move(0, 6.6, 0));
  for (let k = 0; k < 5; k++) g.add(ball(1.4, 0.5, 1, "#ffffff", 5, 3).move(1.9, 6.4, 0).rotY((k / 5) * TAU));
  return g;
}
export function rock(seed = 1): Geo {
  const r = seeded(seed * 11), b = Array.from({ length: 60 }, () => 0.8 + r() * 0.35);
  return surface(8, 5, (u, v) => { const a = u * TAU, t = v * Math.PI, k = b[(Math.round(u * 8) % 8) + Math.round(v * 5) * 8] ?? 1; return [Math.cos(a) * Math.sin(t) * 7 * k, 2 - Math.cos(t) * 4.6 * k, Math.sin(a) * Math.sin(t) * 6 * k]; }, speckle("#8f8a80", "#c2bcae", seed));
}
export function hen(): Geo {
  const g = join(ball(4, 3.1, 2.7, "#fffaf0", 9, 7).move(0, 5, 0), ball(1.8, 2.8, 1.6, "#fffaf0", 7, 5).move(3.2, 8, 0), ball(1.5, 1.4, 1.4, "#fffaf0", 7, 5).move(3.9, 10.4, 0));
  g.add(lathe(5, [[0.7, 0], [0.05, 1.8]], "#f09a1e").rotZ(-Math.PI / 2).move(5.1, 10.2, 0), ball(1.1, 0.9, 0.4, "#dc3226", 6, 4).move(3.7, 12, 0), ball(0.5, 0.8, 0.4, "#dc3226", 5, 4).move(5, 9, 0));
  for (const s of [-1, 1]) g.add(ball(0.3, 0.3, 0.3, "#1c1917", 5, 4).move(4.7, 10.8, s * 1.1), ball(2.5, 1.8, 0.7, "#ecdcc0", 7, 5).move(-0.4, 5.2, s * 2.5), rod([0, 0, s * 1.1], [0, 3, s * 1.1], 0.3, "#f09a1e", 4));
  return g.add(ribbon((t) => [-3 - t * 3.4, 6 + t * 4, 0], (t) => 1.6 - t, [0, 0, 1], "#d9c6a4", 2), ribbon((t) => [-3 - t * 4, 5.6 + t * 2.4, 0], (t) => 1.6 - t, [0, 0, 1], "#fffaf0", 2));
}
/** White village cow with a hump, painted horns and a bell. */
export function cow(): Geo {
  const hide = speckle("#efe4d2", "#fffaf0", 21);
  const g = join(ball(15, 8.4, 7.4, hide, 12, 8).move(0, 19, 0), ball(5, 4.6, 4, hide, 8, 6).move(8, 27, 0), ball(6.4, 5, 4.4, hide, 9, 6).rotZ(0.7).move(15, 24, 0), ball(5.2, 3.7, 3.6, hide, 9, 6).rotZ(-0.35).move(21, 27, 0), ball(2.2, 2.2, 2.7, "#d9a48c", 7, 5).move(25.4, 25.4, 0));
  for (const s of [-1, 1]) {
    g.add(tube((t) => [18.6 - t * 1.6, 29.6 + t * 8, s * (2 + Math.sin(t * 2.4) * 3)], (t) => 1 - 0.7 * t, (_u, v) => rgb(v > 0.5 ? "#e2502a" : "#3d95a0"), 5, 5));
    g.add(ball(2.8, 1, 1.6, "#e6cdb4", 6, 4).move(17.4, 28, s * 4.6), ball(0.6, 0.7, 0.5, "#1c1917", 5, 4).move(22.6, 28.4, s * 2.8));
    for (const x of [-9, 9]) g.add(lathe(7, [[1.6, 0], [1.4, 2.6], [1.5, 8], [2.6, 15]], (_u, v) => rgb(v < 0.3 ? "#5b4636" : "#f4eadb")).move(x, 0, s * 4));
  }
  g.add(tube((t) => [-14 - t * 3, 22 - t * 15, 0], () => 0.6, "#e6d8c2", 4, 3), ball(1.3, 2.4, 1.3, "#5b4636", 6, 4).move(-17, 6, 0));
  return g.add(lathe(10, [[4.6, -0.8], [5, 0], [4.6, 0.8]], "#d9382b").rotZ(1).move(16, 23.4, 0), ball(1.3, 1.5, 1.3, "#ffc233", 7, 5, MAT.gloss).move(18.6, 18.4, 0));
}
export function duck(): Geo {
  return join(ball(4.4, 2.4, 2.6, "#ffffff", 9, 6).move(0, 1.6, 0), ball(1.8, 2, 1.7, "#ffffff", 7, 5).move(3.2, 5, 0), ball(1.4, 0.5, 0.9, "#f7a01e", 6, 4).move(5.2, 4.8, 0), ball(1.6, 1.4, 1.2, "#f2ead8", 6, 4).move(-4, 3, 0));
}
/** A white egret. Its two wings are one strip; it flaps by being squashed up and down. */
export function bird(): Geo {
  const wings = surface(10, 2, (u, v) => { const s = u * 2 - 1, a = Math.abs(s); return [(v - 0.6) * 7 * (1 - a * a * 0.85) - a * a * 5 + a * 2, a * 4, s * 13]; }, (u) => rgb(Math.abs(u * 2 - 1) > 0.8 ? "#c9d2d8" : "#ffffff"));
  return join(ball(6, 1.5, 1.6, "#ffffff", 8, 5), rod([5, 0.4, 0], [10, 0.8, 0], 0.7, "#ffffff", 5), rod([10, 0.8, 0], [13, 0.5, 0], 0.4, "#f7a01e", 4), rod([-5, 0, 0], [-11, 0, 0], 0.35, "#4a4a4a", 4), wings);
}

/** Tiny pieces thrown up while playing; white, so they can be tinted. */
export const chip = () => join(ball(1, 0.6, 0.6, "#ffffff", 4, 3));
export const puff = () => ball(1, 1, 1, "#ffffff", 7, 5);
export const coin = () => join(drum(3, 1, "#ffc62e", 12, 3, MAT.gloss).move(0, -0.5, 0), drum(2, 1.3, "#ffe07a", 12, 2, MAT.gloss).move(0, -0.65, 0)).rotX(Math.PI / 2);
