import { PrismaClient } from "@prisma/client";

/**
 * One Prisma client per server process (cached on globalThis in development so hot
 * reloads don't open new connections). After changing prisma/schema.prisma, run
 * `npx prisma db push` and restart the dev server so it loads the new client.
 *
 * Production runs on MySQL (prisma/mysql/schema.prisma, `npm run db:mysql:generate`) or PostgreSQL
 * (prisma/schema.postgres.prisma, `npm run db:pg:generate`), both generated from schema.prisma. See DEPLOY.md.
 */
const url = process.env.DATABASE_URL ?? "";
/** True when DATABASE_URL points at MySQL or MariaDB. */
export const isMysql = /^mysql:/i.test(url);

const g = globalThis as unknown as { prisma?: PrismaClient };
/**
 * MySQL's default (REPEATABLE READ) lets a transaction that waited for a row lock go on reading the values from before the
 * wait. Our locks (orders, refunds, wallet, stock, number counters) rely on seeing the latest ones, as PostgreSQL shows them.
 */
export const db = g.prisma ?? new PrismaClient({
  // Checkouts queue briefly for the order-number and stock locks; wait for a turn instead of failing after 2 seconds.
  transactionOptions: { maxWait: 10_000, timeout: 20_000, ...(isMysql ? { isolationLevel: "ReadCommitted" as never } : {}) },
});
if (process.env.NODE_ENV !== "production") g.prisma = db;

/** True when DATABASE_URL points at PostgreSQL (production); false for local SQLite. */
export const isPostgres = /^postgres(ql)?:/i.test(url);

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
