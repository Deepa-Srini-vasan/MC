import { readStaged, readStatus, underLauncher } from "@/lib/core/updates";
import { requireOwner } from "@/lib/core/updatesAuth";

export const dynamic = "force-dynamic";

/** Progress for the Software updates page (polled while a package is checked or installed). */
export async function GET() {
  if (!(await requireOwner())) return Response.json({ error: "Not allowed" }, { status: 403 });
  if (!underLauncher()) return Response.json({ state: "idle" });
  const s = readStatus();
  const staged = readStaged();
  return Response.json({ ...s, stagedId: staged?.id ?? null }, { headers: { "Cache-Control": "no-store" } });
}
