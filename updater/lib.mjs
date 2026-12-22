/**
 * Shared code for the in-app updater (release maker + server launcher). Plain Node, no packages:
 * it must run on a bare server before anything is installed.
 *
 * A release package (.nfz) is a plain tar holding exactly three files:
 *   release.json  what it is: version, notes, database type, server type, payload checksum
 *   release.sig   Ed25519 signature of release.json, made with the developer's private key
 *   payload.tgz   the files: app/ (the built site), prisma/ (schema + migrations),
 *                 tools/ (the database migration tool) and updater/ (this code)
 * The server only installs a package whose signature checks out against the public key it
 * already has, so a changed or home-made package is refused.
 */
import { createHash, createPublicKey, verify as edVerify } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const APP_ID = "nutrifoodzee";
export const PACKAGE_FILES = ["release.json", "release.sig", "payload.tgz"];
export const PAYLOAD_TOP = ["app", "prisma", "tools", "updater"];
/** Never shipped in a package, never accepted from one: secrets, databases, customer files. */
export const FORBIDDEN = [/(^|\/)\.env(\..*)?$/, /\.(db|db-journal|db-wal|sqlite|sqlite3|pem|key)$/i, /(^|\/)uploads(\/|$)/, /(^|\/)backups(\/|$)/];

export const platformId = () => `${process.platform}-${process.arch}`;

/** -1, 0 or 1. Plain x.y.z versions (anything after "-" is ignored). */
export function compareVersions(a, b) {
  const p = (v) => String(v).split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? 1 : -1;
  return 0;
}
export const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(String(v));

export function sha256File(file) {
  const h = createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(1 << 20);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

/** Runs a command, never through a shell. Throws with its output when it fails. */
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20, ...opts, env: { COPYFILE_DISABLE: "1", ...(opts.env ?? process.env) } });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (${r.status}): ${(r.stderr || r.stdout || "").trim().slice(-1500)}`);
  return r.stdout;
}

/** A tar entry name is safe when it stays inside the folder it's unpacked into. */
export function safeEntry(name) {
  const n = name.replace(/^\.\//, "");
  if (!n || n.startsWith("/") || n.includes("\\") || n.split("/").includes("..")) return false;
  return true;
}

/** Lists a tar's entries with their types; refuses links, devices and anything that escapes the folder. */
export function checkTarEntries(file, gz, { allowedTop, forbidden = FORBIDDEN } = {}) {
  // -tv prints a type letter first: "-" file, "d" folder, "l" symlink, "h" hard link...
  const out = run("tar", [gz ? "-tvzf" : "-tvf", file]);
  const names = run("tar", [gz ? "-tzf" : "-tf", file]).split("\n").filter(Boolean);
  const types = out.split("\n").filter(Boolean).map((l) => l[0]);
  if (types.length !== names.length) throw new Error("The package's file list could not be read");
  names.forEach((name, i) => {
    if (!safeEntry(name)) throw new Error(`The package has an unsafe path: ${name}`);
    if (types[i] !== "-" && types[i] !== "d") throw new Error(`The package has a link or special file: ${name}`);
    const n = name.replace(/^\.\//, "").replace(/\/$/, "");
    if (allowedTop && n && !allowedTop.includes(n.split("/")[0])) throw new Error(`The package has an unexpected file: ${name}`);
    if (forbidden.some((re) => re.test(n))) throw new Error(`The package contains a file that must never be shipped: ${name}`);
  });
  return names;
}

export function loadPublicKey(file) {
  const text = fs.readFileSync(file, "utf8").trim();
  return createPublicKey({ key: Buffer.from(text.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64"), format: "der", type: "spki" });
}

/**
 * Opens a package into `workDir` and checks it. Returns the release.json contents.
 * Checks: exactly the three expected files, the signature, the payload checksum, and every
 * path inside the payload. It does not unpack the payload (see unpackPayload).
 */
export function openPackage(pkgFile, workDir, publicKey) {
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });
  const entries = checkTarEntries(pkgFile, false, { forbidden: [] }).map((n) => n.replace(/^\.\//, ""));
  if (entries.length !== PACKAGE_FILES.length || !PACKAGE_FILES.every((f) => entries.includes(f))) {
    throw new Error("This isn't a Nutri Foodzee update package (it should hold release.json, release.sig and payload.tgz).");
  }
  run("tar", ["-xf", pkgFile, "-C", workDir, ...PACKAGE_FILES]);
  const manifestBytes = fs.readFileSync(path.join(workDir, "release.json"));
  const sig = Buffer.from(fs.readFileSync(path.join(workDir, "release.sig"), "utf8").trim(), "base64");
  if (!edVerify(null, manifestBytes, publicKey, sig)) {
    throw new Error("The package's signature doesn't match. It wasn't made with your release key, or it was changed after it was made.");
  }
  const m = JSON.parse(manifestBytes.toString("utf8"));
  if (m.app !== APP_ID || m.format !== 1) throw new Error("This package is for a different app or an unknown format.");
  if (!isVersion(m.version)) throw new Error(`The package has an invalid version: ${m.version}`);
  const payload = path.join(workDir, "payload.tgz");
  if (sha256File(payload) !== m.payload?.sha256) throw new Error("The package's files don't match its signature (damaged or changed).");
  checkTarEntries(payload, true, { allowedTop: PAYLOAD_TOP });
  return m;
}

/** Unpacks a checked payload into `dest` (which must not exist yet). */
export function unpackPayload(workDir, dest) {
  fs.mkdirSync(dest, { recursive: true });
  run("tar", ["-xzf", path.join(workDir, "payload.tgz"), "-C", dest, "--no-same-owner"]);
  fs.copyFileSync(path.join(workDir, "release.json"), path.join(dest, "release.json"));
}

/** Writes JSON so a reader never sees half a file. */
export function writeJson(file, data, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode });
  fs.renameSync(tmp, file);
}
export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Minimal .env reader: KEY=value lines, optional quotes, # comments. */
export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1).replace(/\\n/g, "\n");
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

/** Folder layout on the server. Everything lives under one home folder. */
export function layout(home) {
  const u = path.join(home, "updates");
  return {
    home,
    releases: path.join(home, "releases"),
    current: path.join(home, "current"),
    shared: path.join(home, "shared"),
    envFile: path.join(home, "shared", ".env"),
    uploads: path.join(home, "shared", "uploads"),
    data: path.join(home, "shared", "data"),
    backups: path.join(home, "backups"),
    updates: u,
    incoming: path.join(u, "incoming"),
    work: path.join(u, "work"),
    logs: path.join(u, "logs"),
    status: path.join(u, "status.json"),
    staged: path.join(u, "staged.json"),
    request: path.join(u, "request.json"),
    history: path.join(u, "history.json"),
    state: path.join(u, "state.json"),
  };
}

export const INSTALL_STEPS = [
  "Checking the package",
  "Unpacking the new version",
  "Backing up the database",
  "Pausing the store",
  "Applying database changes",
  "Starting the new version",
  "Switching over",
];
