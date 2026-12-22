/**
 * Geometry for the story book's paper-curl page turn (/story). Pure maths, no DOM, so it can be tested.
 *
 * Coordinates are in pixels on the page that is turning, with the spine at x = 0 and the page's
 * outer edge at x = W (y = 0 at the top). The free corner C = (W, cy) sits at the top (cy = 0) or the
 * bottom (cy = H). The reader pulls that corner to a point P; the paper folds along the line halfway
 * between C and P (the perpendicular bisector), so:
 *  - the part of the page on the spine side of the fold stays flat ("front"),
 *  - the part on the corner side flips over onto the spine side ("flap"), showing the back of the page,
 *  - and the page underneath shows where the flap was.
 */

export type Pt = { x: number; y: number };
export type Fold = {
  /** The flat part of the page, as a polygon in page coordinates (empty when fully turned). */
  front: Pt[];
  /** The part that has flipped over, in the back face's own coordinates (spine at u = W). */
  flapBack: Pt[];
  /** CSS matrix(a, b, c, d, e, f) that places the back face (W×H box, origin top-left) on the page. */
  matrix: [number, number, number, number, number, number];
  /** A point on the fold line, and the unit normal pointing from the fold towards the corner. */
  mid: Pt;
  normal: Pt;
  /** How far the corner has been pulled (0 = flat page). */
  pull: number;
};

/** Keeps P where paper can really reach: no further from the spine than the page allows. */
export function constrain(p: Pt, W: number, H: number, cy: number): Pt {
  let q = { ...p };
  const near = { x: 0, y: cy }; // spine end on the same edge as the corner
  const far = { x: 0, y: H - cy }; // the other spine end
  const d1 = Math.hypot(q.x - near.x, q.y - near.y);
  if (d1 > W) q = { x: near.x + ((q.x - near.x) * W) / d1, y: near.y + ((q.y - near.y) * W) / d1 };
  const diag = Math.hypot(W, H);
  const d2 = Math.hypot(q.x - far.x, q.y - far.y);
  if (d2 > diag) q = { x: far.x + ((q.x - far.x) * diag) / d2, y: far.y + ((q.y - far.y) * diag) / d2 };
  return q;
}

/** Cuts a convex polygon by the half-plane (p − m)·n ≤ 0 (keep = "spine side") or ≥ 0. */
export function clipHalf(poly: Pt[], m: Pt, n: Pt, keepSpineSide: boolean): Pt[] {
  const side = (p: Pt) => ((p.x - m.x) * n.x + (p.y - m.y) * n.y) * (keepSpineSide ? -1 : 1);
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) {
      const t = sa / (sa - sb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

const rect = (W: number, H: number): Pt[] => [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];

/** The fold for corner (W, cy) pulled to P (P is constrained first). Null when the page lies flat. */
export function fold(pIn: Pt, W: number, H: number, cy: number): Fold | null {
  const c = { x: W, y: cy };
  const p = constrain(pIn, W, H, cy);
  const pull = Math.hypot(c.x - p.x, c.y - p.y);
  if (pull < 0.5) return null;
  const n = { x: (c.x - p.x) / pull, y: (c.y - p.y) / pull };
  const mid = { x: (c.x + p.x) / 2, y: (c.y + p.y) / 2 };
  const front = clipHalf(rect(W, H), mid, n, true);
  const flap = clipHalf(rect(W, H), mid, n, false);
  // The back face's own coordinates mirror the page (u = W − x); then the flap is reflected over the fold.
  const reflect = (q: Pt) => {
    const d = (q.x - mid.x) * n.x + (q.y - mid.y) * n.y;
    return { x: q.x - 2 * d * n.x, y: q.y - 2 * d * n.y };
  };
  const o = reflect({ x: W, y: 0 }); // where the back face's top-left corner lands
  const matrix: Fold["matrix"] = [-(1 - 2 * n.x * n.x), 2 * n.x * n.y, -2 * n.x * n.y, 1 - 2 * n.y * n.y, o.x, o.y];
  return { front, flapBack: flap.map((q) => ({ x: W - q.x, y: q.y })), matrix, mid, normal: n, pull };
}

/** Applies a CSS matrix to a point (to check where the back face lands). */
export function applyMatrix(m: Fold["matrix"], q: Pt): Pt {
  return { x: m[0] * q.x + m[2] * q.y + m[4], y: m[1] * q.x + m[3] * q.y + m[5] };
}

/** CSS clip-path for a polygon (an empty polygon hides everything). */
export function polygonCss(poly: Pt[]): string {
  if (poly.length < 3) return "polygon(0 0, 0 0, 0 0)";
  return `polygon(${poly.map((q) => `${q.x.toFixed(2)}px ${q.y.toFixed(2)}px`).join(", ")})`;
}

/**
 * The path of a page turned by a click or key: the corner lifts in an arc from (from, cy) to (to, cy),
 * rising a little in the middle the way a hand lifts a page. t runs 0 → 1.
 */
export function turnPath(t: number, from: number, to: number, H: number, cy: number): Pt {
  const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease in and out
  const lift = Math.sin(Math.PI * e) * H * 0.16;
  return { x: from + (to - from) * e, y: cy === 0 ? cy + lift : cy - lift };
}
