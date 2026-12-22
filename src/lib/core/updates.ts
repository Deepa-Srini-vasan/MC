import fs from "node:fs";
import path from "node:path";
import pkg from "../../../package.json";
import { db } from "@/lib/core/db";

/**
 * The admin side of the in-app updater (Admin → Software updates). The admin never changes code itself:
 * it saves packages in updates/incoming and leaves requests in updates/request.json for the launcher
 * (updater/launcher.mjs), which checks, installs and rolls back. It only reads the launcher's status files.
 * Outside the launcher (local development, other hosting) the page explains how to set it up.
 */

export const underLauncher = () => process.env.NFZ_LAUNCHER === "1" && !!process.env.NFZ_HOME;
export const appVersion = () => process.env.APP_VERSION || pkg.version;

function dirs() {
  const home = process.env.NFZ_HOME as string;
  const u = path.join(home, "updates");
  return {
    incoming: path.join(u, "incoming"),
    status: path.join(u, "status.json"),
    staged: path.join(u, "staged.json"),
    request: path.join(u, "request.json"),
    history: path.join(u, "history.json"),
    logs: path.join(u, "logs"),
  };
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export type InstallStatus = {
  state: "idle" | "verifying" | "running" | "done" | "rolled-back" | "failed";
  step?: number;
  steps?: string[];
  version?: string;
  from?: string;
  by?: string;
  startedAt?: string;
  finishedAt?: string | null;
  message?: string;
  failedStep?: number;
  log?: string;
  updatedAt?: string;
};
export type Check = { label: string; ok: boolean; warnOnly?: boolean; info?: boolean; detail?: string };
export type Staged = {
  id: string;
  error?: string;
  ok?: boolean;
  checks?: Check[];
  checkedAt: string;
  by?: string;
  manifest?: { version: string; notes: string; createdAt: string; db: string; platform: string; node: number; bytes: number; files?: number };
};
export type HistoryRow = { version: string; from?: string; by: string; at: string; result: string; seconds?: number; notes?: string; error?: string; log?: string };

export function readStatus(): InstallStatus {
  return readJson<InstallStatus>(dirs().status, { state: "idle" });
}
export function readStaged(): Staged | null {
  return readJson<Staged | null>(dirs().staged, null);
}
export function readHistory(): HistoryRow[] {
  return readJson<HistoryRow[]>(dirs().history, []);
}
/** True while a request is waiting for the launcher, or it is checking/installing. */
export function launcherBusy() {
  const s = readStatus();
  return fs.existsSync(dirs().request) || s.state === "running" || s.state === "verifying";
}

export function sendRequest(req: { action: "verify" | "install" | "discard"; file?: string; id?: string; by: string }) {
  const file = dirs().request;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...req, at: new Date().toISOString() }), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Where a new upload goes. Removes older uploads that were never installed. */
export function newIncomingFile() {
  const dir = dirs().incoming;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { force: true });
  return path.join(dir, `pkg-${Date.now().toString(36)}.nfz`);
}

/** The last lines of an install log (named in history/status), for the owner to pass to the developer. */
export function readLogTail(name: string, lines = 60) {
  if (!/^install-[\w.\-]+\.log$/.test(name)) return null;
  try {
    return fs.readFileSync(path.join(dirs().logs, name), "utf8").split("\n").slice(-lines).join("\n");
  } catch {
    return null;
  }
}

/** Largest package accepted (a full release is about 100–200 MB). */
export const MAX_PACKAGE_BYTES = 600 * 1024 * 1024;

// ---------------- automatic check ----------------

export const FEED_KEY = "updates.feedUrl";
export type Feed = { app: string; version: string; notes?: string; db?: string; platform?: string; url: string; sha256?: string };

export function compareVersions(a: string, b: string) {
  const p = (v: string) => v.split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? 1 : -1;
  return 0;
}

/** Only https addresses (plain http only for this computer while testing). */
export function feedUrlOk(raw: string) {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return false;
    return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname) && process.env.NODE_ENV !== "production") || (u.protocol === "http:" && process.env.NFZ_UPDATE_ALLOW_HTTP === "1");
  } catch {
    return false;
  }
}

export async function fetchFeed(url: string): Promise<Feed> {
  const r = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`The release list answered ${r.status}`);
  const j = (await r.json()) as Feed;
  if (j.app !== "nutrifoodzee" || !/^\d+\.\d+\.\d+$/.test(String(j.version)) || typeof j.url !== "string") throw new Error("The release list isn't in the expected format");
  return j;
}

export const LAST_CHECK_KEY = "updates.lastCheck";
export type LastCheck = { at: string; version?: string; notes?: string; error?: string };

export async function readLastCheck(): Promise<LastCheck | null> {
  const row = await db.setting.findUnique({ where: { key: LAST_CHECK_KEY } });
  try {
    return row ? (JSON.parse(row.value) as LastCheck) : null;
  } catch {
    return null;
  }
}

/** Looks at the release list and remembers what it said. Null when no address is set. */
export async function runFeedCheck(): Promise<LastCheck | null> {
  const row = await db.setting.findUnique({ where: { key: FEED_KEY } });
  if (!row?.value) return null;
  let last: LastCheck;
  try {
    const f = await fetchFeed(row.value);
    last = { at: new Date().toISOString(), version: f.version, notes: f.notes?.slice(0, 2000) };
  } catch (e) {
    last = { at: new Date().toISOString(), error: e instanceof Error ? e.message : "Could not reach the release list" };
  }
  await db.setting.upsert({ where: { key: LAST_CHECK_KEY }, create: { key: LAST_CHECK_KEY, value: JSON.stringify(last) }, update: { value: JSON.stringify(last) } });
  return last;
}
