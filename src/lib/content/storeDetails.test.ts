import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Uses a throwaway SQLite database, never the store's own one. */
const dir = mkdtempSync(path.join(tmpdir(), "nfz-details-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;
let db: typeof import("@/lib/core/db")["db"];

before(async () => {
  execSync("npx prisma db push --skip-generate", { stdio: "pipe", env: process.env });
  db = (await import("@/lib/core/db")).db;
});
after(async () => {
  await db?.$disconnect();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("the client's store details show until staff change them, and a cleared detail stays hidden", async () => {
  const { contentKey, getStoreContent, getStoreLegal, FSSAI_RE, LEGAL_DEFAULTS, legalKey } = await import("./storeContent");
  const KEYS = [contentKey("phone"), contentKey("email"), legalKey("fssai")];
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
