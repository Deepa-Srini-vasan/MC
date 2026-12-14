import { PrismaClient } from "@prisma/client";

/**
 * One Prisma client per server process (cached on globalThis in development so hot
 * reloads don't open new connections). After changing prisma/schema.prisma, run
 * `npx prisma db push` and restart the dev server so it loads the new client.
 *
 * Production runs on PostgreSQL using prisma/schema.postgres.prisma (generated from
 * schema.prisma by `npm run db:pg:generate`), see DEPLOY.md.
 */
const g = globalThis as unknown as { prisma?: PrismaClient };
export const db = g.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") g.prisma = db;

/** True when DATABASE_URL points at PostgreSQL (production); false for local SQLite. */
export const isPostgres = /^postgres(ql)?:/i.test(process.env.DATABASE_URL ?? "");

/**
 * Case-insensitive text match for search boxes. SQLite's LIKE already ignores case (and
 * Prisma rejects `mode` there); PostgreSQL is case-sensitive unless we ask for "insensitive".
 *   where: { name: ci(q) }                     // contains
 *   where: { pincode: ci(q, "startsWith") }
 */
export function ci<O extends "contains" | "startsWith" | "endsWith" = "contains">(value: string, op?: O) {
  const key = op ?? "contains";
  return (isPostgres ? { [key]: value, mode: "insensitive" } : { [key]: value }) as { [K in O]: string } & { mode?: "insensitive" };
}
