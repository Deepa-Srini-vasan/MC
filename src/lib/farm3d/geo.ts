/**
 * Small shape builder for the harvest game's 3D models (/play). No library: every model is made from
 * rounded boxes, tubes and curved surfaces, coloured per corner. Pure maths, so it can be tested.
 *
 * Axes: x = right, y = up, z = towards the camera. Models that drive face +x.
 */
export type V3 = [number, number, number];
/** How a surface reacts to light. */
export const MAT = { matte: 0, gloss: 1, glow: 2, water: 3 } as const;
export const STRIDE = 10; // floats per corner: position 3, normal 3, colour 3, material 1

export function rgb(hex: string): V3 {
  return [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255) as V3;
}
export const mixRgb = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Repeatable random numbers, so the farm looks the same every visit. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

type Paint = string | ((u: number, v: number) => V3);
const painter = (p: Paint) => { if (typeof p !== "string") return p; const c = rgb(p); return () => c; };

/** A list of triangles. Moving and turning change it in place and return it, so calls can be chained. */
export class Geo {
  data: number[] = [];
  get triangles() { return this.data.length / STRIDE / 3; }

  corner(p: V3, n: V3, c: V3, m: number) { this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], m); }

  add(...others: Geo[]) {
    for (const o of others) for (const x of o.data) this.data.push(x);
    return this;
  }
  copy() { const g = new Geo(); g.data = this.data.slice(); return g; }

  private each(fn: (p: V3, n: V3) => [V3, V3]) {
    const d = this.data;
    for (let i = 0; i < d.length; i += STRIDE) {
      const [p, n] = fn([d[i], d[i + 1], d[i + 2]], [d[i + 3], d[i + 4], d[i + 5]]);
      d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = n[0]; d[i + 4] = n[1]; d[i + 5] = n[2];
    }
    return this;
  }
  move(x: number, y: number, z: number) { return this.each((p, n) => [[p[0] + x, p[1] + y, p[2] + z], n]); }
  scale(x: number, y = x, z = x) { return this.each((p, n) => [[p[0] * x, p[1] * y, p[2] * z], unit([n[0] / x, n[1] / y, n[2] / z])]); }
  /** Turn about x, y (yaw: +x towards +z) or z. */
  rotX(a: number) { const c = Math.cos(a), s = Math.sin(a), r = (v: V3): V3 => [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; return this.each((p, n) => [r(p), r(n)]); }
  rotY(a: number) { const c = Math.cos(a), s = Math.sin(a), r = (v: V3): V3 => [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]; return this.each((p, n) => [r(p), r(n)]); }
  rotZ(a: number) { const c = Math.cos(a), s = Math.sin(a), r = (v: V3): V3 => [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]; return this.each((p, n) => [r(p), r(n)]); }
}

export const join = (...g: Geo[]) => new Geo().add(...g);

/** Any curved surface: `at(u, v)` gives the point for u, v from 0 to 1. Normals come from the shape itself. */
export function surface(nu: number, nv: number, at: (u: number, v: number) => V3, paint: Paint, mat: number = MAT.matte): Geo {
  const g = new Geo(), col = painter(paint), e = 0.004;
  const pts: { p: V3; n: V3; c: V3 }[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    // Stay off the poles, where the surface pinches to a point and has no direction.
    const vv = Math.min(0.97, Math.max(0.03, v));
    const a = at(u + e, vv), b = at(u - e, vv), c = at(u, vv + e), d = at(u, vv - e);
    pts.push({ p: at(u, v), n: unit(cross([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - d[0], c[1] - d[1], c[2] - d[2]])), c: col(u, v) });
  }
  const w = nu + 1;
  // Normals must point outwards: away from the middle of each ring on closed shapes, up (or forward) on open sheets.
  const p0 = at(0, 0.5), p1 = at(1, 0.5), closed = Math.hypot(p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]) < 1e-3;
  let out = 0;
  for (let j = 0; j <= nv; j++) {
    const ring = pts.slice(j * w, j * w + w), mid = [0, 1, 2].map((k) => ring.slice(1).reduce((s, q) => s + q.p[k], 0) / nu);
    for (const q of ring) out += closed ? q.n[0] * (q.p[0] - mid[0]) + q.n[1] * (q.p[1] - mid[1]) + q.n[2] * (q.p[2] - mid[2]) : q.n[1] + 0.3 * q.n[2];
  }
  if (out < 0) for (const q of pts) q.n = [-q.n[0], -q.n[1], -q.n[2]];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const q = j * w + i;
    for (const k of [q, q + 1, q + w, q + 1, q + w + 1, q + w]) g.corner(pts[k].p, pts[k].n, pts[k].c, mat);
  }
  return g;
}

/** Round shape along y from a list of [radius, height] points. */
export function lathe(sides: number, profile: [number, number][], paint: Paint, mat: number = MAT.matte): Geo {
  const n = profile.length - 1;
  return surface(sides, n, (u, v) => {
    const f = Math.min(n - 1e-6, Math.max(0, v * n)), i = Math.floor(f), t = f - i, a = u * Math.PI * 2;
    const r = profile[i][0] + (profile[i + 1][0] - profile[i][0]) * t, y = profile[i][1] + (profile[i + 1][1] - profile[i][1]) * t;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }, paint, mat);
}
export const ball = (rx: number, ry: number, rz: number, paint: Paint, nu = 10, nv = 7, mat: number = MAT.matte) =>
  surface(nu, nv, (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI; return [Math.cos(a) * Math.sin(b) * rx, -Math.cos(b) * ry, Math.sin(a) * Math.sin(b) * rz]; }, paint, mat);

/** Upright cylinder with flat ends, standing on y = 0. */
export function drum(r: number, h: number, paint: Paint, sides = 12, top = r, mat: number = MAT.matte): Geo {
  const cap = (y: number, rr: number, up: number) => {
    const g = new Geo(), c = painter(paint)(0, y ? 1 : 0);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      for (const p of [[0, y, 0], [Math.cos(a) * rr, y, Math.sin(a) * rr], [Math.cos(b) * rr, y, Math.sin(b) * rr]] as V3[]) g.corner(p, [0, up, 0], c, mat);
    }
    return g;
  };
  return join(lathe(sides, [[r, 0], [top, h]], paint, mat), cap(0, r, -1), cap(h, top, 1));
}

/** Tube along a path; `radius(t)` for t from 0 to 1. */
export function tube(path: (t: number) => V3, radius: (t: number) => number, paint: Paint, sides = 5, segs = 5, mat: number = MAT.matte): Geo {
  return surface(sides, segs, (u, v) => {
    const p = path(v), q = path(v + 0.01), o = path(v - 0.01);
    const d = unit([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
    const s = unit(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), k = cross(d, s);
    const a = u * Math.PI * 2, r = Math.max(0.001, radius(v)), c = Math.cos(a) * r, n = Math.sin(a) * r;
    return [p[0] + s[0] * c + k[0] * n, p[1] + s[1] * c + k[1] * n, p[2] + s[2] * c + k[2] * n];
  }, paint, mat);
}
export const rod = (a: V3, b: V3, r: number, paint: Paint, sides = 6, mat: number = MAT.matte) =>
  tube((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], () => r, paint, sides, 1, mat);

/** Flat curved strip (leaves, palm fronds): a path, its half width, and the direction it is wide in. */
export function ribbon(path: (t: number) => V3, half: (t: number) => number, side: V3, paint: Paint, segs = 4): Geo {
  return surface(1, segs, (u, v) => { const p = path(v), w = half(v) * (u * 2 - 1); return [p[0] + side[0] * w, p[1] + side[1] * w, p[2] + side[2] * w]; }, paint);
}

/** Box with softly rounded edges, centred on 0,0,0. */
export function box(w: number, h: number, d: number, paint: string, r = 1, mat: number = MAT.matte): Geo {
  const g = new Geo(), c = rgb(paint), half: V3 = [w / 2, h / 2, d / 2];
  const rr = Math.min(r, half[0] * 0.95, half[1] * 0.95, half[2] * 0.95);
  const point = (q: V3): { p: V3; n: V3 } => {
    const inner = q.map((x, k) => Math.min(half[k] - rr, Math.max(rr - half[k], x))) as V3;
    const n = unit([q[0] - inner[0], q[1] - inner[1], q[2] - inner[2]]);
    return { p: [inner[0] + n[0] * rr, inner[1] + n[1] * rr, inner[2] + n[2] * rr], n };
  };
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const b = (ax + 1) % 3, e = (ax + 2) % 3;
    const at = (k: number) => [-half[k], rr - half[k], half[k] - rr, half[k]];
    const bs = at(b), es = at(e);
    const make = (i: number, j: number) => { const q: V3 = [0, 0, 0]; q[ax] = half[ax] * s; q[b] = bs[i]; q[e] = es[j]; return point(q); };
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const m = [make(i, j), make(i + 1, j), make(i, j + 1), make(i + 1, j + 1)];
      for (const k of [0, 1, 2, 1, 3, 2]) g.corner(m[k].p, m[k].n, c, mat);
    }
  }
  return g;
}

/** One flat four-sided panel. */
export function quad(a: V3, b: V3, c: V3, d: V3, paint: string, mat: number = MAT.matte): Geo {
  const g = new Geo(), col = rgb(paint);
  const n = unit(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]));
  for (const p of [a, b, c, a, c, d]) g.corner(p, n, col, mat);
  return g;
}
