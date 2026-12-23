#!/usr/bin/env node
/**
 * Runs before `npm run dev`, `build` and `start` (predev/prebuild/prestart).
 * A project folder copied over AirDrop, a USB stick or a zip download arrives with node_modules marked as
 * quarantined by macOS, so the Prisma query engine (a native .node file) refuses to load and every page fails.
 * This removes the quarantine mark from this project's own node_modules and rebuilds the Prisma client when its
 * engine is missing (for example after copying from another kind of computer). It never downloads anything.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const nm = join(root, "node_modules");
const say = (m) => console.log(`[check-install] ${m}`);

if (!existsSync(nm)) {
  say("node_modules is missing. Run `npm ci` (or `npm install`) first.");
  process.exit(1);
}

if (process.platform === "darwin") {
  try {
    // Read-only probe first; quarantine shows up as the com.apple.quarantine attribute.
    const engineDir = join(nm, ".prisma", "client");
    const probe = existsSync(engineDir) ? execFileSync("xattr", [engineDir], { encoding: "utf8" }) : "";
    const nextSwc = join(nm, "@next");
    const probe2 = existsSync(nextSwc) ? execFileSync("xattr", [nextSwc], { encoding: "utf8" }) : "";
    if (probe.includes("com.apple.quarantine") || probe2.includes("com.apple.quarantine") || execFileSync("xattr", [nm], { encoding: "utf8" }).includes("com.apple.quarantine")) {
      say("This folder was copied from another Mac and macOS has quarantined node_modules. Clearing it for this project…");
      execFileSync("xattr", ["-dr", "com.apple.quarantine", nm], { stdio: "inherit" });
      say("Done.");
    }
  } catch (e) {
    say(`Could not check macOS quarantine (${e.message}). If pages fail with a Prisma engine error, run: xattr -dr com.apple.quarantine node_modules`);
  }
}

const clientDir = join(nm, ".prisma", "client");
const hasEngine = existsSync(clientDir) && readdirSync(clientDir).some((f) => f.includes(process.platform === "win32" ? "windows" : process.platform) && f.endsWith(".node"));
if (!hasEngine) {
  say("The Prisma client has no engine for this computer. Rebuilding it (npx prisma generate)…");
  execFileSync("npx", ["prisma", "generate"], { stdio: "inherit", shell: process.platform === "win32" });
}
