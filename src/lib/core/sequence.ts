import type { Prisma } from "@prisma/client";
import { isMysql } from "@/lib/core/db";

/**
 * Next number of a counter kept in Setting (orders, quotes, returns, purchase orders, production runs).
 * Call it inside a transaction. The first write locks the counter row and works on its latest value, so a second
 * transaction waits here for the first to finish and then gets the next number.
 * (Reading first and writing after let two checkouts at the same moment get the same order number.)
 * `start` is the value before the first number: 100000 → the first one is 100001.
 */
export async function nextInSequence(tx: Prisma.TransactionClient, key: string, start: number): Promise<number> {
  if (isMysql) {
    // Prisma's upsert isn't one statement on MySQL: the first orders ever, arriving together, would clash creating the row.
    await tx.$executeRaw`INSERT INTO \`Setting\` (\`key\`, \`value\`) VALUES (${key}, ${String(start + 1)}) ON DUPLICATE KEY UPDATE \`value\` = CAST(\`value\` AS UNSIGNED) + 1`;
    return Number((await tx.setting.findUniqueOrThrow({ where: { key } })).value);
  }
  const row = await tx.setting.upsert({ where: { key }, update: { key }, create: { key, value: String(start) } });
  const n = Number(row.value) + 1;
  await tx.setting.update({ where: { key }, data: { value: String(n) } });
  return n;
}
