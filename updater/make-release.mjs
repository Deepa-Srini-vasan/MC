#!/usr/bin/env node
/**
 * Makes a signed release package for the in-app updater (Admin → Software updates).
 *
 *   node updater/make-release.mjs --version 1.4.0 --notes "New combo offers page"
 *
 * Options
 *   --version x.y.z     the new version (default: package.json "version"); must be higher than the live one
 *   --notes "..."       what's new, shown to the store owner before they install (or --notes-file path)
 *   --db postgresql     database type of the live store: postgresql (default) or sqlite
 *   --skip-build        reuse the last build (only when nothing changed since)
 *   --out dir           where the package goes (default: ./release-packages)
 *   --base-url https://…/  also write latest.json for the automatic "Check for updates" (URL of the folder
 *                       you upload the package to)
 *
 * Build on the same kind of machine as the live server (a Linux server needs a Linux build: run this on
 * the server itself, a Linux PC or a Linux CI job), because the database engine and image library inside
 * are made for one system. The package records the system it was built on, and the live store refuses a
 * package for a different one.
 *
 * Signs with ~/.nutrifoodzee/release-signing-key.pem (or NFZ_SIGNING_KEY). Make it once with
 * `node updater/keygen.mjs`. Never ships .env files, databases, uploads, backups or keys: it stops if it
 * finds one.
 */
import { createHash, createPrivateKey, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ID, FORBIDDEN, PACKAGE_FILES, compareVersions, isVersion, loadPublicKey, openPackage, platformId, run, sha256File } from "./lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);
const fail = (msg) => {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
};

const pkgJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = opt("version") ?? pkgJson.version;
if (!isVersion(version)) fail(`--version must look like 1.4.0 (got "${version}")`);
const notes = (opt("notes-file") ? fs.readFileSync(opt("notes-file"), "utf8") : opt("notes") ?? "").trim();
if (!notes) fail('Add --notes "what changed" so the store owner knows what they are installing.');
const dbKind = opt("db") ?? "postgresql";
if (!["postgresql", "sqlite"].includes(dbKind)) fail("--db must be postgresql or sqlite");
const outDir = path.resolve(opt("out") ?? path.join(root, "release-packages"));
const keyFile = process.env.NFZ_SIGNING_KEY || path.join(os.homedir(), ".nutrifoodzee", "release-signing-key.pem");
const pubFile = process.env.NFZ_RELEASE_PUBLIC_KEY || path.join(here, "release-public-key.pub");
if (!fs.existsSync(keyFile)) fail(`No signing key at ${keyFile}. Make one with: node updater/keygen.mjs`);
if (!fs.existsSync(pubFile)) fail(`No public key at ${pubFile}. It is made with the signing key (node updater/keygen.mjs).`);

const step = (s) => console.log(`\n▸ ${s}`);

// ---------- 1. Build ----------
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const localIsSqlite = /provider\s*=\s*"sqlite"/.test(fs.readFileSync(path.join(root, "prisma/schema.prisma"), "utf8"));
if (!flag("skip-build")) {
  step(`Building the site for ${dbKind} (takes a minute or two)`);
  try {
    run(npm, ["run", dbKind === "postgresql" ? "build:pg" : "build"], { cwd: root, stdio: "inherit" });
  } finally {
    // build:pg switches this computer's database client to PostgreSQL; switch it back for local work.
    if (dbKind === "postgresql" && localIsSqlite) run("npx", ["prisma", "generate"], { cwd: root });
  }
}
const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) fail("No build found (.next/standalone/server.js). Run without --skip-build.");

// ---------- 2. Gather the files ----------
step("Gathering the files");
const work = fs.mkdtempSync(path.join(os.tmpdir(), `nfz-release-${version}-`));
const stage = path.join(work, "stage");
const bad = (rel) => FORBIDDEN.some((re) => re.test(rel.split(path.sep).join("/")));
const copy = (src, dest, skipTop = []) =>
  fs.cpSync(src, dest, {
    recursive: true,
    dereference: true,
    filter: (p) => {
      const rel = path.relative(src, p);
      if (!rel) return true;
      if (skipTop.includes(rel.split(path.sep)[0])) return false;
      return !bad(rel) && !rel.split(path.sep).includes(".DS_Store");
    },
  });
// The built site, without its copy of public/ (taken fresh below) and never its .env.
copy(standalone, path.join(stage, "app"), ["public"]);
copy(path.join(root, "public"), path.join(stage, "app", "public"));
copy(path.join(root, ".next", "static"), path.join(stage, "app", ".next", "static"));
// Database schema and migrations.
fs.mkdirSync(path.join(stage, "prisma"), { recursive: true });
const schemaFile = dbKind === "postgresql" ? "schema.postgres.prisma" : "schema.prisma";
if (!fs.existsSync(path.join(root, "prisma", schemaFile))) fail(`prisma/${schemaFile} is missing`);
fs.copyFileSync(path.join(root, "prisma", schemaFile), path.join(stage, "prisma", schemaFile));
if (dbKind === "postgresql") copy(path.join(root, "prisma", "migrations"), path.join(stage, "prisma", "migrations"));
// The migration tool (Prisma CLI) with everything it needs.
const nm = path.join(root, "node_modules");
const tools = path.join(stage, "tools", "node_modules");
const seen = new Set();
const addPkg = (name, fromDir) => {
  const candidates = [path.join(fromDir, "node_modules", name), path.join(nm, name)];
  const dir = candidates.find((d) => fs.existsSync(path.join(d, "package.json")));
  if (!dir) return; // optional dependency not installed on this system
  if (seen.has(dir)) return;
  seen.add(dir);
  const rel = path.relative(nm, dir);
  fs.cpSync(dir, path.join(tools, rel), { recursive: true, dereference: true, filter: (p) => !path.relative(dir, p).startsWith(`node_modules${path.sep}.bin`) });
  const pj = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  for (const d of Object.keys({ ...pj.dependencies, ...pj.optionalDependencies })) addPkg(d, dir);
};
addPkg("prisma", root);
// The updater itself (so the server gets the newest launcher) and the public key.
fs.mkdirSync(path.join(stage, "updater"), { recursive: true });
for (const f of ["lib.mjs", "launcher.mjs"]) fs.copyFileSync(path.join(here, f), path.join(stage, "updater", f));
fs.copyFileSync(pubFile, path.join(stage, "updater", "release-public-key.pub"));

// ---------- 3. Safety check: nothing secret or personal ----------
step("Checking nothing secret is included");
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) fail(`Unexpected link in the package: ${path.relative(stage, p)}`);
    if (e.isDirectory()) walk(p, out);
    else out.push(path.relative(stage, p));
  }
  return out;
};
const files = walk(stage);
const leaks = files.filter((f) => bad(f));
if (leaks.length) fail(`These must never be shipped: ${leaks.slice(0, 5).join(", ")}`);

// ---------- 4. Pack, describe and sign ----------
step("Packing and signing");
const payload = path.join(work, "payload.tgz");
run("tar", ["-czf", payload, "-C", stage, "app", "prisma", "tools", "updater"]);
const schemaHash = createHash("sha256").update(fs.readFileSync(path.join(stage, "prisma", schemaFile))).digest("hex");
const manifest = {
  format: 1,
  app: APP_ID,
  version,
  notes,
  createdAt: new Date().toISOString(),
  db: dbKind,
  platform: platformId(),
  node: Number(process.versions.node.split(".")[0]),
  schemaHash,
  payload: { file: "payload.tgz", sha256: sha256File(payload), bytes: fs.statSync(payload).size, files: files.length },
};
const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(work, "release.json"), manifestBytes);
const signature = sign(null, manifestBytes, createPrivateKey(fs.readFileSync(keyFile)));
fs.writeFileSync(path.join(work, "release.sig"), signature.toString("base64"));
fs.mkdirSync(outDir, { recursive: true });
const name = `${APP_ID}-${version}-${dbKind}-${manifest.platform}.nfz`;
const outFile = path.join(outDir, name);
run("tar", ["-cf", outFile, "-C", work, ...PACKAGE_FILES]);

// ---------- 5. Prove the package opens with the public key ----------
step("Checking the finished package");
const check = openPackage(outFile, path.join(work, "check"), loadPublicKey(pubFile));
if (compareVersions(check.version, version) !== 0) fail("Self-check failed");
fs.rmSync(work, { recursive: true, force: true });

const baseUrl = opt("base-url");
if (baseUrl) {
  const latest = { app: APP_ID, version, notes, db: dbKind, platform: manifest.platform, url: new URL(name, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).href, sha256: sha256File(outFile) };
  fs.writeFileSync(path.join(outDir, "latest.json"), JSON.stringify(latest, null, 2));
}
const mb = (fs.statSync(outFile).size / 1048576).toFixed(1);
console.log(`\n✓ ${path.relative(process.cwd(), outFile)} (${mb} MB, ${files.length} files, ${dbKind}, ${manifest.platform})`);
console.log("  Upload it in Admin → Software updates" + (baseUrl ? ", or upload it and latest.json to your release folder." : "."));
