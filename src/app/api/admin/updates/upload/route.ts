import fs from "node:fs";
import { logActivity } from "@/lib/core/audit";
import { launcherBusy, MAX_PACKAGE_BYTES, newIncomingFile, sendRequest, underLauncher } from "@/lib/core/updates";
import { requireOwner, sameOrigin } from "@/lib/core/updatesAuth";

export const dynamic = "force-dynamic";

/**
 * Admin → Software updates: receives a release package (.nfz) as the raw request body, streams it to
 * updates/incoming and asks the launcher to check it. Nothing is installed here.
 * Kept out of middleware (src/middleware.ts) so large files aren't cut at 10 MB.
 */
export async function POST(req: Request) {
  const owner = await requireOwner();
  if (!owner || !sameOrigin(req)) return Response.json({ error: "Only the store owner can upload updates." }, { status: 403 });
  if (!underLauncher()) return Response.json({ error: "Updates can only be installed on a server set up with the launcher." }, { status: 409 });
  if (launcherBusy()) return Response.json({ error: "An update is already being checked or installed. Please wait for it to finish." }, { status: 409 });
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_PACKAGE_BYTES) return Response.json({ error: "That file is too big to be an update package." }, { status: 413 });
  if (!req.body) return Response.json({ error: "No file received." }, { status: 400 });

  const file = newIncomingFile();
  const out = fs.createWriteStream(file, { mode: 0o600 });
  let bytes = 0;
  try {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PACKAGE_BYTES) throw new Error("too big");
      if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
    }
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
  } catch (e) {
    out.destroy();
    fs.rmSync(file, { force: true });
    const big = e instanceof Error && e.message === "too big";
    return Response.json({ error: big ? "That file is too big to be an update package." : "The upload stopped part-way. Please try again." }, { status: big ? 413 : 400 });
  }
  if (bytes < 1024) {
    fs.rmSync(file, { force: true });
    return Response.json({ error: "That file is empty or isn't an update package." }, { status: 400 });
  }
  sendRequest({ action: "verify", file, by: owner.phone });
  await logActivity(owner.phone, "settings", "uploaded a software update package", { detail: `${(bytes / 1048576).toFixed(1)} MB` });
  return Response.json({ ok: true });
}
