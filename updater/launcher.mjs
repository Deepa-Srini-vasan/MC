#!/usr/bin/env node
/**
 * Nutri Foodzee launcher: runs the live store and installs updates approved in
 * Admin → Software updates, with no one logging in to the server.
 *
 *   node updater/launcher.mjs setup <package.nfz> --home /srv/nutrifoodzee   first install on a new server
 *   node /srv/nutrifoodzee/current/updater/launcher.mjs                       run the store (systemd ExecStart)
 *
 * How it works
 * - It listens on PORT (default 3000; put Nginx/Caddy in front) and passes every request to the site,
 *   which it runs as a child process on a private port.
 * - The admin panel never touches code itself. It saves an uploaded package in updates/incoming and
 *   writes updates/request.json; this launcher picks that up, checks the package's signature and
 *   writes the result to updates/staged.json. When the owner clicks Install, it:
 *     checks the package again → unpacks it into releases/<version> → backs up the database →
 *     shows customers a "back in a minute" page → applies database changes → starts the new version
 *     on the other private port and waits until it answers → switches traffic over → stops the old one.
 *   If any step fails it puts the database backup back (when the database was changed), keeps the old
 *   version running, and records what went wrong. Progress is in updates/status.json.
 * - What an update never touches: shared/.env (settings and keys), shared/uploads (photos and files),
 *   the database's data, and everything staff set in the admin.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  INSTALL_STEPS, compareVersions, layout, loadPublicKey, openPackage, parseEnv, platformId, readJson, run, unpackPayload, writeJson,
} from "./lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const argOpt = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
// releases/<version>/updater → home is three levels up.
const home = path.resolve(argOpt("home") ?? process.env.NFZ_HOME ?? path.resolve(fs.realpathSync(here), "..", "..", ".."));
const L = layout(home);
const PUBLIC_KEY_FILE = process.env.NFZ_UPDATE_PUBLIC_KEY_FILE || path.join(here, "release-public-key.pub");

const ts = () => new Date().toISOString();
const say = (...a) => console.log(`[updater ${ts()}]`, ...a);

// ---------------------------------------------------------------- settings

function loadSettings() {
  const fileEnv = fs.existsSync(L.envFile) ? parseEnv(fs.readFileSync(L.envFile, "utf8")) : {};
  const env = { ...fileEnv };
  // A relative SQLite path lives in shared/data, never inside a release folder (it would be lost on update).
  const url = env.DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  if (url.startsWith("file:") && !path.isAbsolute(url.slice(5))) {
    fs.mkdirSync(L.data, { recursive: true });
    env.DATABASE_URL = `file:${path.resolve(L.data, url.slice(5).replace(/^\.\//, ""))}`;
  } else if (url) env.DATABASE_URL = url;
  env.UPLOAD_DIR = path.resolve(L.shared, env.UPLOAD_DIR ?? process.env.UPLOAD_DIR ?? "uploads");
  const port = Number(process.env.PORT ?? fileEnv.PORT ?? 3000);
  const listenHost = process.env.NFZ_LISTEN_HOST ?? fileEnv.NFZ_LISTEN_HOST ?? "127.0.0.1";
  const appPorts = (process.env.NFZ_APP_PORTS ?? fileEnv.NFZ_APP_PORTS ?? `${port + 1000},${port + 1001}`).split(",").map(Number);
  return { env, port, listenHost, appPorts };
}
const dbKindOf = (url) => (/^postgres(ql)?:\/\//.test(url ?? "") ? "postgresql" : (url ?? "").startsWith("file:") ? "sqlite" : "unknown");
const manifestOf = (dir) => readJson(path.join(dir, "release.json"), {});

// ---------------------------------------------------------------- database tools

function prismaCli(releaseDir, args, env, log) {
  const cli = path.join(releaseDir, "tools", "node_modules", "prisma", "build", "index.js");
  log(`$ prisma ${args.join(" ")}`);
  const out = run(process.execPath, [cli, ...args], {
    cwd: releaseDir,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: env.DATABASE_URL, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" },
  });
  log(out.trim());
}
function applySchema(releaseDir, m, env, log) {
  if (m.db === "postgresql") prismaCli(releaseDir, ["migrate", "deploy", "--schema", "prisma/schema.postgres.prisma"], env, log);
  // SQLite has no migration history here; db push changes the tables and refuses (fails) if data would be lost.
  else prismaCli(releaseDir, ["db", "push", "--skip-generate", "--schema", "prisma/schema.prisma"], env, log);
}
const has = (cmd) => spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0;
const sqlitePath = (url) => url.slice(5).split("?")[0];
const pgUrl = (url) => url.split("?")[0];

function backupDb(env, label, log) {
  fs.mkdirSync(L.backups, { recursive: true, mode: 0o700 });
  const stamp = ts().replace(/[:.]/g, "-");
  const kind = dbKindOf(env.DATABASE_URL);
  if (kind === "sqlite") {
    const src = sqlitePath(env.DATABASE_URL);
    const out = path.join(L.backups, `before-${label}-${stamp}.sqlite`);
    if (has("sqlite3")) run("sqlite3", [src, `.backup '${out}'`]);
    else fs.copyFileSync(src, out);
    fs.chmodSync(out, 0o600);
    log(`Database copied to ${out}`);
    return { kind, file: out };
  }
  if (kind === "postgresql") {
    const out = path.join(L.backups, `before-${label}-${stamp}.dump`);
    run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--file=${out}`, pgUrl(env.DATABASE_URL)]);
    fs.chmodSync(out, 0o600);
    log(`Database saved to ${out}`);
    return { kind, file: out };
  }
  throw new Error("DATABASE_URL in shared/.env is missing or not a SQLite/PostgreSQL address");
}
function restoreDb(env, backup, log) {
  log(`Putting the database back from ${backup.file}`);
  if (backup.kind === "sqlite") {
    const dest = sqlitePath(env.DATABASE_URL);
    for (const ext of ["-wal", "-shm", "-journal"]) fs.rmSync(dest + ext, { force: true });
    fs.copyFileSync(backup.file, dest);
  } else {
    run("pg_restore", ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--single-transaction", `--dbname=${pgUrl(env.DATABASE_URL)}`, backup.file]);
  }
  log("Database restored");
}
function keepNewest(dir, prefix, n) {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => f.startsWith(prefix)).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(n)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}

// ---------------------------------------------------------------- running the site

const apps = new Map(); // port -> { child, dir, version }
let target = null; // private port receiving traffic
let maintenance = false;
let busy = false;
let stopping = false;
let restartDelay = 1000;

function startApp(dir, port, settings) {
  const m = manifestOf(dir);
  fs.mkdirSync(L.logs, { recursive: true });
  const out = fs.openSync(path.join(L.logs, "site.log"), "a");
  const child = spawn(process.execPath, [path.join(dir, "app", "server.js")], {
    cwd: path.join(dir, "app"),
    stdio: ["ignore", out, out],
    env: {
      ...process.env,
      ...settings.env,
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      NFZ_LAUNCHER: "1",
      NFZ_HOME: home,
      APP_VERSION: m.version ?? "",
    },
  });
  fs.closeSync(out);
  const rec = { child, dir, version: m.version, port, startedAt: Date.now() };
  apps.set(port, rec);
  child.on("exit", (code, signal) => {
    if (apps.get(port)?.child === child) apps.delete(port);
    if (stopping || busy || rec.stopRequested) return;
    if (port === target) {
      // The live site stopped by itself: start it again, waiting longer each time it keeps failing.
      say(`Site stopped (code ${code ?? signal}); restarting in ${restartDelay / 1000}s`);
      const delay = restartDelay;
      restartDelay = Math.min(restartDelay * 2, 30_000);
      setTimeout(() => {
        if (!stopping && !busy && !apps.has(port)) startApp(dir, port, loadSettings());
      }, delay);
    }
  });
  setTimeout(() => {
    if (apps.get(port)?.child === child) restartDelay = 1000;
  }, 60_000).unref();
  say(`Started v${m.version} on private port ${port}`);
  return rec;
}
function stopApp(port, waitMs = 10_000) {
  const rec = apps.get(port);
  if (!rec) return Promise.resolve();
  rec.stopRequested = true;
  return new Promise((resolve) => {
    const t = setTimeout(() => rec.child.kill("SIGKILL"), waitMs);
    rec.child.once("exit", () => {
      clearTimeout(t);
      apps.delete(port);
      resolve();
    });
    rec.child.kill("SIGTERM");
  });
}
function waitHealthy(port, version, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const rec = apps.get(port);
      if (!rec) return reject(new Error("The new version stopped while starting (see updates/logs/site.log)"));
      const req = http.get({ host: "127.0.0.1", port, path: "/api/health", timeout: 5000 }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          const j = (() => { try { return JSON.parse(body); } catch { return {}; } })();
          if (res.statusCode === 200 && j.ok && (!version || j.version === version)) return resolve(j);
          again(j.ok === false ? "database not answering" : `status ${res.statusCode}`);
        });
      });
      req.on("error", () => again("not answering yet"));
      req.on("timeout", () => req.destroy());
    };
    const again = (why) => (Date.now() > until ? reject(new Error(`The new version didn't start properly in time (${why})`)) : setTimeout(tick, 1000));
    tick();
  });
}

// ---------------------------------------------------------------- public server (proxy)

const MAINTENANCE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="15"><title>Back in a minute · Nutri Foodzee</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f3ea;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f3318}
main{max-width:30rem;margin:1.5rem;padding:2.5rem 2rem;background:#fff;border-radius:28px;box-shadow:0 18px 40px -24px rgba(40,60,20,.45);text-align:center}
h1{margin:.2rem 0 .6rem;font-size:1.6rem}p{margin:0;color:#4a5c42;line-height:1.55}.dot{display:inline-block;width:10px;height:10px;margin:0 3px;border-radius:50%;background:#3d8b1f;animation:b 1.2s infinite ease-in-out}
.dot:nth-child(2){animation-delay:.15s}.dot:nth-child(3){animation-delay:.3s}@keyframes b{0%,80%,100%{opacity:.25}40%{opacity:1}}</style></head>
<body><main><div aria-hidden="true"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
<h1>We're making the store better</h1><p>Nutri Foodzee is updating and will be back in a minute. This page refreshes by itself. Your cart is saved.</p></main></body></html>`;

function sendMaintenance(req, res) {
  const wantsJson = (req.headers.accept ?? "").includes("application/json") || (req.url ?? "").startsWith("/api/");
  res.writeHead(503, { "Content-Type": wantsJson ? "application/json" : "text/html; charset=utf-8", "Retry-After": "30", "Cache-Control": "no-store" });
  res.end(wantsJson ? JSON.stringify({ error: "The store is updating. Please try again in a minute.", updating: true }) : MAINTENANCE_HTML);
}
/** While the site is paused, the admin's progress screen still needs the step it's on (no personal data in it). */
function sendPublicStatus(res) {
  const s = readJson(L.status, { state: "idle" });
  const safe = { state: s.state, step: s.step, steps: s.steps, version: s.version, from: s.from, startedAt: s.startedAt, finishedAt: s.finishedAt, message: s.message, viaLauncher: true };
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(safe));
}

function startProxy(settings) {
  const appendClientIp = settings.listenHost !== "127.0.0.1" && settings.listenHost !== "::1";
  const forwardHeaders = (req) => {
    const h = { ...req.headers };
    // Behind Nginx/Caddy (the normal setup) the proxy already set X-Forwarded-For; pass it on unchanged.
    if (appendClientIp) h["x-forwarded-for"] = [h["x-forwarded-for"], req.socket.remoteAddress].filter(Boolean).join(", ");
    return h;
  };
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith("/api/admin/updates/status") && (maintenance || !target)) return sendPublicStatus(res);
    if (maintenance || !target || !apps.has(target)) return sendMaintenance(req, res);
    const up = http.request({ host: "127.0.0.1", port: target, method: req.method, path: req.url, headers: forwardHeaders(req) }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.statusMessage, r.rawHeaders);
      r.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) sendMaintenance(req, res);
      else res.destroy();
    });
    req.pipe(up);
  });
  // Live connections (websockets) are passed straight through.
  server.on("upgrade", (req, socket, head) => {
    if (maintenance || !target) return socket.destroy();
    const up = net.connect(target, "127.0.0.1", () => {
      const h = forwardHeaders(req);
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
      if (head?.length) up.write(head);
      up.pipe(socket).pipe(up);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
  });
  server.requestTimeout = 0; // large update uploads can take a while
  server.headersTimeout = 60_000;
  server.listen(settings.port, settings.listenHost, () => say(`Store on http://${settings.listenHost}:${settings.port}`));
  return server;
}

// ---------------------------------------------------------------- update requests

function currentRelease() {
  try {
    const dir = fs.realpathSync(L.current);
    return { dir, manifest: manifestOf(dir) };
  } catch {
    return null;
  }
}
function setStatus(patch) {
  const s = { ...readJson(L.status, {}), ...patch, updatedAt: ts() };
  writeJson(L.status, s);
  return s;
}
function addHistory(entry) {
  const h = readJson(L.history, []);
  h.unshift(entry);
  writeJson(L.history, h.slice(0, 50));
}
const insideIncoming = (file) => {
  const p = path.resolve(file);
  return p.startsWith(path.resolve(L.incoming) + path.sep) && fs.existsSync(p);
};

/** The checks shown to the owner before Install. Throws only for an unreadable/unsigned package. */
function checkPackage(file, workDir) {
  const m = openPackage(file, workDir, loadPublicKey(PUBLIC_KEY_FILE));
  const cur = currentRelease()?.manifest ?? {};
  const settings = loadSettings();
  const liveDb = dbKindOf(settings.env.DATABASE_URL);
  const checks = [
    { label: "Signed with your release key", ok: true },
    { label: `Newer than the live version (v${cur.version ?? "?"})`, ok: !cur.version || compareVersions(m.version, cur.version) > 0 },
    { label: `Made for this database (${liveDb})`, ok: m.db === liveDb },
    { label: `Made for this server (${platformId()})`, ok: m.platform === platformId() },
    { label: `Node.js version ${m.node}`, ok: m.node === Number(process.versions.node.split(".")[0]), warnOnly: true, detail: m.node !== Number(process.versions.node.split(".")[0]) ? `server has ${process.versions.node}` : undefined },
    { label: m.db === liveDb && cur.schemaHash === m.schemaHash ? "No database changes" : "Includes database changes (a backup is taken first)", ok: true, info: true },
  ];
  return { manifest: m, checks, ok: checks.every((c) => c.ok || c.warnOnly) };
}

async function handleRequest(reqData) {
  const { action } = reqData;
  if (action === "verify") {
    const file = String(reqData.file ?? "");
    if (!insideIncoming(file)) return say("Ignored a verify request for a file outside updates/incoming");
    const id = path.basename(file).replace(/\.nfz$/, "");
    setStatus({ state: "verifying", message: "Checking the package…" });
    const work = path.join(L.work, `verify-${id}`);
    try {
      const { manifest, checks, ok } = checkPackage(file, work);
      const { payload, ...shown } = manifest;
      writeJson(L.staged, { id, file, manifest: { ...shown, bytes: fs.statSync(file).size, files: payload?.files }, checks, ok, checkedAt: ts(), by: reqData.by });
      setStatus({ state: "idle", message: ok ? `v${manifest.version} is ready to install` : `v${manifest.version} can't be installed here` });
    } catch (e) {
      fs.rmSync(file, { force: true });
      writeJson(L.staged, { id, error: e.message, checkedAt: ts(), by: reqData.by });
      setStatus({ state: "idle", message: e.message });
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
    return;
  }
  if (action === "discard") {
    const st = readJson(L.staged);
    if (st?.file && insideIncoming(st.file)) fs.rmSync(st.file, { force: true });
    fs.rmSync(L.staged, { force: true });
    setStatus({ state: "idle", message: "" });
    return;
  }
  if (action === "install") {
    const st = readJson(L.staged);
    if (!st || st.id !== reqData.id || !st.ok || !insideIncoming(st.file)) {
      setStatus({ state: "failed", message: "That package isn't ready to install any more. Upload it again." });
      return;
    }
    await install(st, reqData.by ?? "admin");
  }
}

async function install(staged, by) {
  busy = true;
  const settings = loadSettings();
  const cur = currentRelease();
  const oldPort = target;
  const newPort = settings.appPorts.find((p) => p !== oldPort) ?? settings.appPorts[0];
  const version = staged.manifest.version;
  const started = Date.now();
  fs.mkdirSync(L.logs, { recursive: true });
  const logName = `install-${version}-${ts().replace(/[:.]/g, "-")}.log`;
  const logFile = path.join(L.logs, logName);
  const log = (line) => fs.appendFileSync(logFile, `[${ts()}] ${line}\n`);
  let step = 0;
  const go = (i) => {
    step = i;
    log(`--- ${INSTALL_STEPS[i]}`);
    setStatus({ state: "running", step: i, steps: INSTALL_STEPS, message: `${INSTALL_STEPS[i]}…` });
  };
  setStatus({ state: "running", version, from: cur?.manifest.version, by, startedAt: ts(), finishedAt: null, step: 0, steps: INSTALL_STEPS, log: logName, message: "Starting…" });
  log(`Installing v${version} over v${cur?.manifest.version} (asked by ${by})`);
  const work = path.join(L.work, `install-${staged.id}`);
  const dest = path.join(L.releases, version);
  let backup = null;
  let dbChanged = false;
  let newStarted = false;
  try {
    go(0);
    const { manifest, ok, checks } = checkPackage(staged.file, work);
    if (!ok) throw new Error(`The package failed its checks: ${checks.filter((c) => !c.ok && !c.warnOnly).map((c) => c.label).join("; ")}`);

    go(1);
    if (cur && path.resolve(cur.dir) === path.resolve(dest)) throw new Error(`v${version} is already the live version`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.rmSync(`${dest}.partial`, { recursive: true, force: true });
    unpackPayload(work, `${dest}.partial`);
    fs.renameSync(`${dest}.partial`, dest);
    log(`Unpacked into ${dest}`);

    go(2);
    const needsDb = manifest.schemaHash !== cur?.manifest.schemaHash;
    if (dbKindOf(settings.env.DATABASE_URL) === "postgresql" && !has("pg_dump")) throw new Error("pg_dump isn't installed on the server, so the database can't be backed up first (install the PostgreSQL client tools).");
    backup = backupDb(settings.env, version, log);

    go(3);
    maintenance = true;
    await new Promise((r) => setTimeout(r, 2000)); // let requests already running finish

    go(4);
    if (needsDb) {
      dbChanged = true;
      applySchema(dest, manifest, settings.env, log);
    } else log("No database changes in this version");

    go(5);
    startApp(dest, newPort, settings);
    newStarted = true;
    await waitHealthy(newPort, version);
    log(`v${version} answers on private port ${newPort}`);

    go(6);
    target = newPort;
    maintenance = false;
    if (oldPort && oldPort !== newPort) await stopApp(oldPort);
    const link = `${L.current}.new`;
    fs.rmSync(link, { force: true });
    fs.symlinkSync(path.relative(home, dest), link);
    fs.renameSync(link, L.current);
    writeJson(L.state, { current: version, previous: cur?.manifest.version ?? null, switchedAt: ts() });
    fs.rmSync(staged.file, { force: true });
    fs.rmSync(L.staged, { force: true });
    // Keep the live version plus the two before it, and the last five database backups.
    const keep = new Set([version, cur?.manifest.version].filter(Boolean));
    const others = fs.readdirSync(L.releases).filter((v) => !keep.has(v) && !v.endsWith(".partial")).sort(compareVersions).reverse();
    for (const v of others.slice(1)) fs.rmSync(path.join(L.releases, v), { recursive: true, force: true });
    keepNewest(L.backups, "before-", 5);
    keepNewest(L.logs, "install-", 20);
    const secs = Math.round((Date.now() - started) / 1000);
    log(`Done in ${secs}s`);
    setStatus({ state: "done", step: INSTALL_STEPS.length, finishedAt: ts(), message: `Updated to v${version} in ${secs} seconds.` });
    addHistory({ version, from: cur?.manifest.version, by, at: ts(), result: "installed", seconds: secs, notes: manifest.notes, log: logName });
    say(`Updated to v${version}`);
  } catch (e) {
    log(`FAILED at "${INSTALL_STEPS[step]}": ${e.stack ?? e.message}`);
    say(`Update to v${version} failed: ${e.message}`);
    setStatus({ state: "running", message: "Something went wrong. Putting the old version back…" });
    let rollbackError = null;
    try {
      if (newStarted) await stopApp(newPort, 5000);
      if (dbChanged && backup) {
        if (oldPort) await stopApp(oldPort);
        restoreDb(settings.env, backup, log);
        if (cur && oldPort) {
          startApp(cur.dir, oldPort, settings);
          await waitHealthy(oldPort, cur.manifest.version);
        }
      } else if (cur && oldPort && !apps.has(oldPort)) {
        startApp(cur.dir, oldPort, settings);
        await waitHealthy(oldPort, cur.manifest.version);
      }
      target = oldPort;
      maintenance = false;
      if (fs.existsSync(dest) && path.resolve(dest) !== path.resolve(cur?.dir ?? "")) fs.rmSync(dest, { recursive: true, force: true });
      log("Old version is running again");
    } catch (re) {
      rollbackError = re;
      log(`ROLLBACK FAILED: ${re.stack ?? re.message}`);
    }
    const secs = Math.round((Date.now() - started) / 1000);
    setStatus({
      state: rollbackError ? "failed" : "rolled-back",
      finishedAt: ts(),
      failedStep: step,
      message: rollbackError
        ? `The update failed at "${INSTALL_STEPS[step]}" and the old version could not be started again: ${rollbackError.message}. The database backup is ${backup?.file ?? "not made"}. Ask the developer to check the server.`
        : `The update failed at "${INSTALL_STEPS[step]}": ${e.message}. Nothing changed: v${cur?.manifest.version} is still live${dbChanged ? " and the database was put back as it was" : ""}.`,
    });
    addHistory({ version, from: cur?.manifest.version, by, at: ts(), result: rollbackError ? "failed" : "rolled back", seconds: secs, error: e.message, log: logName });
    // A package that failed once would fail again: clear it, so the owner isn't offered it a second time.
    fs.rmSync(staged.file, { force: true });
    fs.rmSync(L.staged, { force: true });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    busy = false;
  }
}

function watchRequests() {
  setInterval(async () => {
    if (busy || !fs.existsSync(L.request)) return;
    const r = readJson(L.request);
    fs.rmSync(L.request, { force: true });
    if (!r?.action) return;
    busy = r.action === "install";
    try {
      await handleRequest(r);
    } catch (e) {
      say("Request failed:", e.message);
      setStatus({ state: "failed", message: e.message });
    } finally {
      busy = false;
    }
  }, 1500);
}

// ---------------------------------------------------------------- commands

async function setup(pkgFile) {
  if (!pkgFile || !fs.existsSync(pkgFile)) throw new Error("Usage: node updater/launcher.mjs setup <package.nfz> --home /srv/nutrifoodzee");
  if (currentRelease()) throw new Error(`${home} is already set up. Install updates from Admin → Software updates.`);
  for (const d of [L.releases, L.shared, L.uploads, L.data, L.backups, L.incoming, L.work, L.logs]) fs.mkdirSync(d, { recursive: true });
  fs.chmodSync(L.backups, 0o700);
  const work = path.join(L.work, "setup");
  const m = openPackage(path.resolve(pkgFile), work, loadPublicKey(PUBLIC_KEY_FILE));
  if (m.platform !== platformId()) throw new Error(`This package is for ${m.platform}; this server is ${platformId()}.`);
  const dest = path.join(L.releases, m.version);
  unpackPayload(work, dest);
  fs.rmSync(work, { recursive: true, force: true });
  fs.symlinkSync(path.relative(home, dest), L.current);
  writeJson(L.state, { current: m.version, previous: null, switchedAt: ts() });
  console.log(`✓ v${m.version} unpacked into ${dest}`);
  if (!fs.existsSync(L.envFile)) {
    console.log(`\nNext: put the store's settings in ${L.envFile} (same settings as DEPLOY.md, section 2),`);
    console.log("then create the tables: node updater/launcher.mjs migrate --home " + home);
  } else {
    const s = loadSettings();
    if (dbKindOf(s.env.DATABASE_URL) !== m.db) throw new Error(`The package is for ${m.db} but DATABASE_URL in shared/.env is ${dbKindOf(s.env.DATABASE_URL)}.`);
    applySchema(dest, m, s.env, console.log);
    console.log("✓ Database tables are ready");
  }
  console.log(`\nStart the store with: node ${path.join(L.current, "updater", "launcher.mjs")}  (or the systemd service in docs/launch/software-updates.md)`);
}

async function main() {
  const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "run";
  if (cmd === "setup") return setup(argv[1]);
  if (cmd === "migrate") {
    const cur = currentRelease();
    if (!cur) throw new Error("Not set up yet: run setup first");
    applySchema(cur.dir, cur.manifest, loadSettings().env, console.log);
    return console.log("✓ Database tables are ready");
  }
  if (cmd !== "run") throw new Error(`Unknown command "${cmd}". Use: setup, migrate, or no command to run the store.`);

  const cur = currentRelease();
  if (!cur) throw new Error(`${home} isn't set up yet. Run: node updater/launcher.mjs setup <package.nfz> --home ${home}`);
  for (const d of [L.incoming, L.work, L.logs, L.uploads]) fs.mkdirSync(d, { recursive: true });
  const prev = readJson(L.status);
  if (prev?.state === "running" || prev?.state === "verifying") {
    setStatus({ state: "failed", finishedAt: ts(), message: `The server restarted during an update. v${cur.manifest.version} is running. If the database was being changed, check the newest backup in ${L.backups}.` });
  }
  const settings = loadSettings();
  const port = settings.appPorts[0];
  startApp(cur.dir, port, settings);
  target = port;
  const server = startProxy(settings);
  watchRequests();
  waitHealthy(port, cur.manifest.version).then(() => say(`v${cur.manifest.version} is up`), (e) => say(`Warning: ${e.message}`));
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    say("Stopping");
    server.close();
    await Promise.all([...apps.keys()].map((p) => stopApp(p, 8000)));
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
