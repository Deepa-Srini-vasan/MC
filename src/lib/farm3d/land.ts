import { CELL, FIELDS, MILL, WORLD_H, WORLD_W } from "@/lib/content/milletHarvest";

/** The shape of the land around the farm: flat where you drive, soft hills outside, and a pond to the north. */
export const POND = { x: 330, z: -118, rx: 108, rz: 56 };
const EDGE = 45;

const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

export function landHeight(x: number, z: number): number {
  const dx = Math.max(-EDGE - x, x - WORLD_W - EDGE, 0), dz = Math.max(-EDGE - z, z - WORLD_H - EDGE, 0);
  const out = Math.hypot(dx, dz);
  if (!out) return 0;
  const pond = Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
  const hill = smooth(out / 320) * (18 + 120 * noise(x * 0.0042 + 3, z * 0.0042 + 7)) * (z > WORLD_H ? 0.45 : 1);
  return hill * smooth(pond - 1.15) - 9 * (1 - smooth((pond - 0.72) / 0.4));
}

const inField = (x: number, z: number) => FIELDS.some((f) => x > f.x - 4 && x < f.x + f.cols * CELL + 4 && z > f.y - 4 && z < f.y + f.rows * CELL + 4);
/** How high the harvester stands: a little higher on ploughed soil. */
export const driveHeight = (x: number, z: number) => (inField(x, z) ? 2.4 : 0);

/** Land triangles as position + normal. */
export function landMesh(step = 26): Float32Array {
  const x0 = -900, x1 = 2100, z0 = -900, z1 = 1500, out: number[] = [];
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step);
  const pts: number[][] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * step, z = z0 + j * step, a = landHeight(x + 4, z) - landHeight(x - 4, z), b = landHeight(x, z + 4) - landHeight(x, z - 4), l = Math.hypot(a, 8, b);
    pts.push([x, landHeight(x, z), z, -a / l, 8 / l, -b / l]);
  }
  const w = nx + 1;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const q = j * w + i; for (const k of [q, q + 1, q + w, q + 1, q + w + 1, q + w]) out.push(...pts[k]); }
  return new Float32Array(out);
}

export const MAP_BOX = [-100, -100, WORLD_W + 200, WORLD_H + 200];
/** Paints where the dirt roads (red) and the paved mill yard (green) are. */
export function paintMap(c: HTMLCanvasElement): HTMLCanvasElement {
  c.width = MAP_BOX[2]; c.height = MAP_BOX[3];
  const x = c.getContext("2d")!;
  x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
  x.translate(-MAP_BOX[0], -MAP_BOX[1]);
  x.globalCompositeOperation = "lighten"; x.lineCap = "round"; x.lineJoin = "round";
  const mx = MILL.x + MILL.w / 2, my = MILL.y + MILL.h / 2;
  // Several strokes from wide and faint to narrow and full give the road a soft edge.
  for (let k = 0; k <= 8; k++) {
    x.strokeStyle = `rgb(${Math.round((k / 8) * 255)},0,0)`; x.lineWidth = 54 - k * 4;
    for (const f of FIELDS) {
      const fx = f.x + (f.cols * CELL) / 2, fy = f.y + (f.rows * CELL) / 2, turn = (my + fy) / 2 + 40;
      x.beginPath(); x.moveTo(mx, my); x.lineTo(mx, turn); x.lineTo(fx, turn); x.lineTo(fx, fy); x.stroke();
    }
    x.fillStyle = `rgb(0,${Math.round((k / 8) * 255)},0)`;
    const g = 8 - k * 1.5;
    x.beginPath(); x.roundRect(MILL.x - g, MILL.y - g, MILL.w + g * 2, MILL.h + g * 2, 20); x.fill();
  }
  return c;
}
