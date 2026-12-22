/**
 * Story book page-curl geometry (src/lib/content/pageCurl.ts).
 * Run: npx tsx --test src/lib/content/pageCurl.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMatrix, clipHalf, constrain, fold, polygonCss, turnPath } from "@/lib/content/pageCurl";

const W = 400, H = 500;
const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const area = (p: { x: number; y: number }[]) =>
  Math.abs(p.reduce((s, q, i) => s + q.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * q.y, 0)) / 2;

test("a flat page has no fold", () => {
  assert.equal(fold({ x: W, y: H }, W, H, H), null);
});

test("the corner cannot be pulled further from the spine than the page is wide", () => {
  const p = constrain({ x: -900, y: H }, W, H, H);
  near(Math.hypot(p.x, p.y - H), W);
  const q = constrain({ x: -50, y: -800 }, W, H, H);
  assert.ok(Math.hypot(q.x, q.y - 0) <= Math.hypot(W, H) + 0.01);
  assert.ok(Math.hypot(q.x, q.y - H) <= W + 0.01);
});

test("a small peel at the bottom corner: a small flap, most of the page stays flat", () => {
  const f = fold({ x: W - 60, y: H - 60 }, W, H, H)!;
  assert.ok(area(f.front) > W * H * 0.9);
  near(area(f.front) + area(f.flapBack), W * H, 1);
  // The corner of the back face lands where the reader pulled it.
  near(applyMatrix(f.matrix, { x: 0, y: H }).x, W - 60);
  near(applyMatrix(f.matrix, { x: 0, y: H }).y, H - 60);
});

test("halfway: the fold is the middle of the page", () => {
  const f = fold({ x: 0, y: H }, W, H, H)!;
  near(area(f.front), W * H / 2, 1);
  near(f.mid.x, W / 2);
});

test("fully turned: the page lies on the left, mirrored over the spine", () => {
  const f = fold({ x: -W, y: H }, W, H, H)!;
  near(area(f.front), 0, 1);
  near(area(f.flapBack), W * H, 1);
  // The back face's outer top corner (u = 0) lands at the left page's outer top corner.
  const tl = applyMatrix(f.matrix, { x: 0, y: 0 });
  near(tl.x, -W); near(tl.y, 0);
  const br = applyMatrix(f.matrix, { x: W, y: H });
  near(br.x, 0); near(br.y, H);
});

test("top corner works the same way", () => {
  const f = fold({ x: W - 80, y: 40 }, W, H, 0)!;
  const c = applyMatrix(f.matrix, { x: 0, y: 0 });
  near(c.x, W - 80); near(c.y, 40);
});

test("half-plane clipping and the CSS polygon", () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  near(area(clipHalf(sq, { x: 5, y: 5 }, { x: 1, y: 0 }, true)), 50);
  assert.equal(polygonCss([]), "polygon(0 0, 0 0, 0 0)");
  assert.match(polygonCss(sq), /^polygon\(0\.00px 0\.00px, 10\.00px 0\.00px/);
});

test("a click turn runs from corner to corner and lifts in the middle", () => {
  const a = turnPath(0, W, -W, H, H), b = turnPath(1, W, -W, H, H), m = turnPath(0.5, W, -W, H, H);
  near(a.x, W); near(b.x, -W); near(a.y, H); near(b.y, H);
  assert.ok(m.y < H);
});
