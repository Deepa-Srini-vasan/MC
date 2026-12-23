import { test, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/core/db";
import { contentKey, getStoreContent, getStoreLegal, FSSAI_RE, LEGAL_DEFAULTS, legalKey } from "./storeContent";

const KEYS = [contentKey("phone"), contentKey("email"), legalKey("fssai")];
// The rows this test changes are put back exactly as they were.
const saved = db.setting.findMany({ where: { key: { in: KEYS } } });
after(async () => {
  const rows = await saved;
  await db.setting.deleteMany({ where: { key: { in: KEYS } } });
  for (const r of rows) await db.setting.create({ data: r });
  await db.$disconnect();
});

test("the client's store details show until staff change them, and a cleared detail stays hidden", async () => {
  await saved;
  await db.setting.deleteMany({ where: { key: { in: KEYS } } });
  let c = await getStoreContent();
  assert.equal(c.phone, "+91 97905 77015");
  assert.equal(c.email, "innovativefoodstore@gmail.com");
  assert.match((await getStoreLegal()).fssai, FSSAI_RE);
  assert.equal(LEGAL_DEFAULTS.gstin, "", "the GSTIN waits for the client's confirmation");

  for (const key of KEYS) await db.setting.create({ data: { key, value: "" } });
  c = await getStoreContent();
  assert.equal(c.phone, "");
  assert.equal(c.email, "");
  assert.equal((await getStoreLegal()).fssai, "");
});
