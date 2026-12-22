"use server";

import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { logActivity } from "@/lib/core/audit";
import { staffLimitShared } from "@/lib/core/rateLimit";
import { checkTotpForUser, spendRecoveryCode } from "@/lib/auth/staffSecurity";
import {
  FEED_KEY, LAST_CHECK_KEY, MAX_PACKAGE_BYTES, runFeedCheck, appVersion, compareVersions, feedUrlOk, fetchFeed, launcherBusy, newIncomingFile, readStaged, sendRequest, underLauncher,
} from "@/lib/core/updates";
import { requireOwner } from "@/lib/core/updatesAuth";

export type UpdateResult = { error?: string; ok?: string } | undefined;
const PAGE = "/admin/updates";

async function owner() {
  const u = await requireOwner();
  if (!u) throw new Error("Only the store owner (Admin role) can manage software updates.");
  return u;
}
const msg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** Install the checked package: asks for the owner's password and two-step code again. */
export async function installUpdate(_prev: UpdateResult, fd: FormData): Promise<UpdateResult> {
  try {
    const u = await owner();
    if (!underLauncher()) return { error: "Updates can only be installed on a server set up with the launcher." };
    if (!(await staffLimitShared(`update-install:${u.id}`, 8))) return { error: "Too many tries. Please wait 15 minutes and try again." };
    const password = String(fd.get("password") ?? "");
    if (!u.password || !(await bcrypt.compare(password, u.password))) return { error: "Your password is not correct." };
    if (u.totpEnabled) {
      const code = String(fd.get("code") ?? "").trim();
      const ok = /^\d{3}\s?\d{3}$/.test(code) ? await checkTotpForUser(u, code.replace(/\s/g, "")) : code ? await spendRecoveryCode(u, code) : false;
      if (!ok) return { error: "That code didn’t work. Use the newest code from your authenticator app." };
    }
    const staged = readStaged();
    const id = String(fd.get("id") ?? "");
    if (!staged || staged.id !== id || !staged.ok || !staged.manifest) return { error: "That package isn’t ready to install any more. Please upload it again." };
    if (launcherBusy()) return { error: "An update is already running." };
    sendRequest({ action: "install", id, by: u.phone });
    await logActivity(u.phone, "settings", "started a software update", { target: `v${staged.manifest.version}`, detail: `from v${appVersion()}` });
    return { ok: "Installing…" };
  } catch (e) {
    return { error: msg(e, "Could not start the update") };
  }
}

export async function discardUpdate() {
  const u = await owner();
  if (!underLauncher() || launcherBusy()) return;
  sendRequest({ action: "discard", by: u.phone });
  await logActivity(u.phone, "settings", "removed an uploaded update package");
  revalidatePath(PAGE);
}

// ---------------- automatic check ----------------

export async function saveFeedUrl(_prev: UpdateResult, fd: FormData): Promise<UpdateResult> {
  try {
    const u = await owner();
    const url = String(fd.get("feedUrl") ?? "").trim();
    if (url && !feedUrlOk(url)) return { error: "Use a full https:// address, like https://updates.example.com/nutrifoodzee/latest.json" };
    if (url) await db.setting.upsert({ where: { key: FEED_KEY }, create: { key: FEED_KEY, value: url }, update: { value: url } });
    else await db.setting.deleteMany({ where: { key: { in: [FEED_KEY, LAST_CHECK_KEY] } } });
    await logActivity(u.phone, "settings", url ? "set the software update address" : "removed the software update address");
    revalidatePath(PAGE);
    return { ok: url ? "Saved. The store will look for new versions there." : "Removed. Updates are by upload only." };
  } catch (e) {
    return { error: msg(e, "Could not save") };
  }
}

/** Looks at the release list now (the button). The page also looks when it opens, at most every 6 hours. */
export async function checkForUpdate(): Promise<UpdateResult> {
  try {
    await owner();
    const last = await runFeedCheck();
    revalidatePath(PAGE);
    if (!last) return { error: "Add the update address first." };
    if (last.error) return { error: last.error };
    return { ok: compareVersions(last.version!, appVersion()) > 0 ? `Version ${last.version} is available.` : "You have the newest version." };
  } catch (e) {
    return { error: msg(e, "Could not check for updates") };
  }
}

/** Downloads the newest package from the release list and hands it to the launcher to check. */
export async function downloadUpdate(): Promise<UpdateResult> {
  let file: string | null = null;
  try {
    const u = await owner();
    if (!underLauncher()) return { error: "Updates can only be installed on a server set up with the launcher." };
    if (launcherBusy()) return { error: "An update is already being checked or installed." };
    const row = await db.setting.findUnique({ where: { key: FEED_KEY } });
    if (!row?.value) return { error: "Add the update address first." };
    const feed = await fetchFeed(row.value);
    if (compareVersions(feed.version, appVersion()) <= 0) return { ok: "You already have the newest version." };
    const url = new URL(feed.url, row.value).href;
    if (!feedUrlOk(url)) return { error: "The release list points to an address that isn’t https." };
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15 * 60_000) });
    if (!r.ok || !r.body) return { error: `The package could not be downloaded (${r.status}).` };
    file = newIncomingFile();
    const out = fs.createWriteStream(file, { mode: 0o600 });
    const hash = createHash("sha256");
    let bytes = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PACKAGE_BYTES) throw new Error("The package is too big.");
      hash.update(value);
      if (!out.write(value)) await new Promise<void>((res) => out.once("drain", () => res()));
    }
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
    if (feed.sha256 && hash.digest("hex") !== feed.sha256) throw new Error("The download was damaged (its checksum doesn’t match). Please try again.");
    sendRequest({ action: "verify", file, by: u.phone });
    await logActivity(u.phone, "settings", "downloaded a software update package", { target: `v${feed.version}` });
    revalidatePath(PAGE);
    return { ok: `Downloaded version ${feed.version}. Checking it…` };
  } catch (e) {
    if (file) fs.rmSync(file, { force: true });
    return { error: msg(e, "Could not download the update") };
  }
}
