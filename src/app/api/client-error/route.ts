import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { clientIp, hit } from "@/lib/core/rateLimit";

/** Browser-side crashes caught by the error pages. Small, rate-limited, no personal data. */
export async function POST(req: Request) {
  if (hit(`client-error:${clientIp(req.headers)}`, 5, 60_000)) return new NextResponse(null, { status: 204 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : undefined);
  const err = new Error(str(b.message, 300) || "Client error");
  err.stack = `Error: ${err.message}\n${str(b.stack, 1500) ?? ""}`;
  await reportError(err, { where: `browser ${str(b.area, 20) ?? ""}`.trim(), path: str(b.path, 200)?.split("?")[0], digest: str(b.digest, 40) });
  return new NextResponse(null, { status: 204 });
}
