import { NextResponse } from "next/server";
import { db, isPostgres } from "@/lib/db";
import { storageMode } from "@/lib/storage";
import { messagingMode } from "@/lib/notify";
import pkg from "../../../../package.json";

export const dynamic = "force-dynamic";

/**
 * Health check for uptime monitors: 200 when the database answers, 503 when it doesn't.
 * Shows only modes and the app version, never hosts, keys or counts.
 */
export async function GET() {
  const started = Date.now();
  let dbOk = false;
  try {
    await db.user.count({ take: 1 });
    dbOk = true;
  } catch {
    dbOk = false;
  }
  const body = {
    ok: dbOk,
    version: process.env.APP_VERSION || pkg.version,
    time: new Date().toISOString(),
    database: { ok: dbOk, kind: isPostgres ? "postgresql" : "sqlite", ms: Date.now() - started },
    storage: storageMode(),
    messaging: messagingMode(),
  };
  return NextResponse.json(body, { status: dbOk ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
