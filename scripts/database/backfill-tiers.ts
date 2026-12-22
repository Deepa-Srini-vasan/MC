/**
 * One-time backfill of loyalty tiers for existing customers (no WhatsApp messages are sent).
 *
 *   npx tsx scripts/database/backfill-tiers.ts          (dry run: prints what would change)
 *   npx tsx scripts/database/backfill-tiers.ts --apply  (saves the tiers)
 *
 * Uses the same rules as the app: delivered retail spend in the last 12 months, refunds taken off,
 * thresholds from Settings. Running it again is safe.
 */
import { db } from "../../src/lib/core/db";
import { getSettings } from "../../src/lib/core/settings";
import { TIER_LABEL, isTier, rollingSpendByUser, tierForSpend } from "../../src/lib/marketing/loyaltyTiers";

const apply = process.argv.includes("--apply");

async function main() {
  const s = await getSettings();
  const spend = await rollingSpendByUser();
  const users = await db.user.findMany({ where: { role: "CUSTOMER" }, select: { id: true, phone: true, loyaltyTier: true } });
  const counts: Record<string, number> = {};
  let changed = 0;
  for (const u of users) {
    const after = tierForSpend(spend.get(u.id) ?? 0, s);
    counts[after] = (counts[after] ?? 0) + 1;
    const before = isTier(u.loyaltyTier) ? u.loyaltyTier : "MEMBER";
    if (before === after) continue;
    changed++;
    console.log(`${u.phone}: ${TIER_LABEL[before]} → ${TIER_LABEL[after]} (₹${Math.round((spend.get(u.id) ?? 0) / 100)})`);
    if (apply) await db.user.update({ where: { id: u.id }, data: { loyaltyTier: after, tierUpdatedAt: new Date() } });
  }
  console.log(`\n${users.length} customers · ${changed} ${apply ? "updated" : "would change"} · ${Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(", ")}`);
  if (!apply && changed) console.log("Dry run. Re-run with --apply to save.");
}

main().finally(() => db.$disconnect());
