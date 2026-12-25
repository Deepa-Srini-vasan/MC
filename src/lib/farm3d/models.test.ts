import { test } from "node:test";
import assert from "node:assert/strict";
import { STRIDE, type Geo } from "./geo";
import { ball, drum, tube } from "./geo";
import * as M from "./models";
import { driveHeight, landHeight } from "./land";
import { CROP_IDS, FIELDS, MILL, SOLIDS, START, inMill } from "@/lib/content/milletHarvest";

const models: [string, Geo, number][] = [
  ...CROP_IDS.map((c): [string, Geo, number] => [c, M.cropClump(c), 1100]),
  ["harvester", M.harvesterBody(), 5000], ["wheel", M.wheel(9, 7), 3500], ["cutter", M.cutterHead(36), 2500], ["reel", M.reel(36), 2000], ["heap", M.grainHeap(), 400],
  ["mill", M.millTower(), 5000], ["sails", M.millSails(), 5500], ["house", M.house(), 4000], ["silo", M.silo(), 2500], ["palm", M.coconutPalm(), 1600], ["tree", M.shadeTree(), 1600],
  ["cow", M.cow(), 2500], ["hen", M.hen(), 1200], ["bed", M.fieldBed(240, 192, 8), 1000], ["stubble", M.stubble(), 200], ["fence", M.fence(), 400], ["cart", M.cart(), 6000], ["well", M.well(), 1500],
];

test("every 3D model is complete: real numbers, unit normals, sensible size", () => {
  for (const [name, g, most] of models) {
    assert.ok(g.triangles > 10 && g.triangles <= most, `${name}: ${g.triangles} triangles`);
    assert.equal(g.data.length % (STRIDE * 3), 0, name);
    for (let i = 0; i < g.data.length; i += STRIDE) {
      const c = g.data.slice(i, i + STRIDE);
      assert.ok(c.every(Number.isFinite), `${name}: bad number at ${i}`);
      assert.ok(Math.abs(Math.hypot(c[3], c[4], c[5]) - 1) < 0.01, `${name}: normal at ${i}`);
      assert.ok(c.slice(6, 9).every((v) => v >= 0 && v <= 1.001), `${name}: colour at ${i}`);
    }
  }
});

test("the land is flat where you drive, and buildings leave the start and the mill yard open", () => {
  assert.equal(landHeight(START.x, START.y), 0);
  assert.equal(landHeight(0, 0), 0);
  assert.ok(driveHeight(FIELDS[0].x + 50, FIELDS[0].y + 50) > 0);
  const clear = (x: number, y: number) => SOLIDS.every((s) => Math.hypot(s.x - x, s.y - y) >= s.r);
  assert.ok(clear(START.x, START.y));
  assert.ok(clear(MILL.x + MILL.w / 2, MILL.y + MILL.h / 2) && inMill(MILL.x + MILL.w / 2, MILL.y + MILL.h / 2));
  for (const f of FIELDS) for (const x of [f.x, f.x + 240]) for (const y of [f.y, f.y + 192]) assert.ok(clear(x, y), `${f.id} corner`);
});

test("closed shapes are lit from the outside", () => {
  for (const [name, g] of [["ball", ball(5, 5, 5, "#ffffff")], ["drum", drum(5, 10, "#ffffff").move(0, -5, 0)], ["tube", tube((t) => [0, t * 10 - 5, 0], () => 4, "#ffffff", 8, 4)]] as [string, Geo][]) {
    for (let i = 0; i < g.data.length; i += STRIDE) {
      const [x, y, z, a, b, c] = g.data.slice(i, i + 6);
      assert.ok(x * a + y * b + z * c > -0.01, `${name}: normal points inwards at ${i}`);
    }
  }
});
