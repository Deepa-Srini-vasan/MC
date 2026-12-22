import { createHash } from "node:crypto";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { normalisePhone } from "@/lib/auth/auth";
import { lowPackaging } from "@/lib/orders/packaging";

export const EXPIRY_WARN_DAYS = 45;
const SETTING_KEY = "alert.lowStock";
const REPEAT_AFTER_MS = 24 * 3600_000;
const ALERT_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE"];
const MAX_LINES = 25;

export type LowStockRow = { variantId: string; name: string; label: string; sku: string; stock: number; lowStockAt: number };
export type ExpiringRow = { batchId: string; name: string; label: string; batchNo: string; qty: number; expiryDate: Date };

/** Pack sizes on sale whose sellable stock (unexpired, not recalled) is at or below their alert level. */
export async function lowStockVariants(): Promise<LowStockRow[]> {
  const now = new Date();
  const variants = await db.variant.findMany({
    where: { isActive: true, product: { isActive: true } },
    include: { product: { select: { name: true } }, batches: { where: { expiryDate: { gt: now }, recalledAt: null }, select: { qtyOnHand: true } } },
  });
  return variants
    .map((v) => ({ variantId: v.id, name: v.product.name, label: v.label, sku: v.sku, lowStockAt: v.lowStockAt, stock: v.batches.reduce((s, b) => s + b.qtyOnHand, 0) }))
    .filter((r) => r.stock <= r.lowStockAt)
    .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));
}

/** Batches still holding stock that expire within the warning window (or already have). */
export async function expiringBatches(days = EXPIRY_WARN_DAYS): Promise<ExpiringRow[]> {
  const rows = await db.batch.findMany({
    where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { lte: new Date(Date.now() + days * 86400000) } },
    include: { variant: { select: { label: true, product: { select: { name: true } } } } },
    orderBy: { expiryDate: "asc" },
  });
  return rows.map((b) => ({ batchId: b.id, name: b.variant.product.name, label: b.variant.label, batchNo: b.batchNo, qty: b.qtyOnHand, expiryDate: b.expiryDate }));
}

/** Who gets stock alerts: LOW_STOCK_ALERT_PHONES, or every active admin, manager and warehouse staff member. */
async function recipients(): Promise<{ phones: string[]; emails: string[] }> {
  const fromEnv = (process.env.LOW_STOCK_ALERT_PHONES ?? "")
    .split(",")
    .map((p) => normalisePhone(p.trim()))
    .filter((p): p is string => !!p);
  if (fromEnv.length) return { phones: [...new Set(fromEnv)], emails: [] };
  const staff = await db.user.findMany({ where: { role: { in: ALERT_ROLES }, staffActive: true }, select: { phone: true, email: true } });
  return { phones: [...new Set(staff.map((s) => s.phone))], emails: [...new Set(staff.map((s) => s.email).filter((e): e is string => !!e))] };
}

const day = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

type LowPackRow = Awaited<ReturnType<typeof lowPackaging>>[number];

function buildMessage(low: LowStockRow[], expiring: ExpiringRow[], pack: LowPackRow[] = []) {
  const lines = ["Nutri Foodzee stock alert"];
  if (low.length) {
    lines.push("", `Low stock (${low.length}):`);
    for (const r of low.slice(0, MAX_LINES)) lines.push(`• ${r.name} ${r.label} (${r.sku}): ${r.stock} left, alert at ${r.lowStockAt}`);
    if (low.length > MAX_LINES) lines.push(`…and ${low.length - MAX_LINES} more`);
  }
  if (expiring.length) {
    lines.push("", `Expiring within ${EXPIRY_WARN_DAYS} days (${expiring.length}):`);
    const now = Date.now();
    for (const b of expiring.slice(0, MAX_LINES)) {
      lines.push(`• ${b.name} ${b.label} batch ${b.batchNo}: ${b.qty} units, ${b.expiryDate.getTime() <= now ? "EXPIRED" : "expires"} ${day(b.expiryDate)}`);
    }
    if (expiring.length > MAX_LINES) lines.push(`…and ${expiring.length - MAX_LINES} more`);
  }
  if (pack.length) {
    lines.push("", `Packaging material low (${pack.length}):`);
    for (const m of pack.slice(0, MAX_LINES)) lines.push(`• ${m.name}: ${m.onHand} ${m.unit} left, alert at ${m.reorderAt}`);
    if (pack.length > MAX_LINES) lines.push(`…and ${pack.length - MAX_LINES} more`);
  }
  lines.push("", "Open Admin → Inventory & batches (and Packaging) to restock.");
  return lines.join("\n");
}

export type StockAlertResult =
  | { sent: true; low: number; expiring: number; recipients: number }
  | { sent: false; reason: "nothing" | "repeat" | "no-recipients"; low: number; expiring: number };

/**
 * Sends one stock alert to staff listing low-stock pack sizes and batches close to expiry.
 * The same alert is not repeated within 24 hours unless `force` is set (the "Send alert now" button).
 */
export async function checkLowStock(opts: { force?: boolean } = {}): Promise<StockAlertResult> {
  const [low, expiring, pack] = await Promise.all([lowStockVariants(), expiringBatches(), lowPackaging()]);
  const counts = { low: low.length, expiring: expiring.length };
  if (!low.length && !expiring.length && !pack.length) return { sent: false, reason: "nothing", ...counts };

  // Fingerprint ignores exact counts above zero so a sale or two doesn't re-trigger the alert.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([low.map((r) => `${r.variantId}:${r.stock === 0 ? 0 : 1}`), expiring.map((b) => b.batchId), pack.map((m) => `${m.id}:${m.onHand <= 0 ? 0 : 1}`)]))
    .digest("hex")
    .slice(0, 32);
  const prev = await db.setting.findUnique({ where: { key: SETTING_KEY } });
  if (!opts.force && prev) {
    try {
      const last = JSON.parse(prev.value) as { fingerprint?: string; sentAt?: string };
      if (last.fingerprint === fingerprint && last.sentAt && Date.now() - Date.parse(last.sentAt) < REPEAT_AFTER_MS) {
        return { sent: false, reason: "repeat", ...counts };
      }
    } catch {
      // Unreadable value: treat as never sent.
    }
  }

  const to = await recipients();
  if (!to.phones.length && !to.emails.length) return { sent: false, reason: "no-recipients", ...counts };
  const body = buildMessage(low, expiring, pack);
  for (const p of to.phones) await notify("WHATSAPP", p, "stock_alert", body);
  for (const e of to.emails) await notify("EMAIL", e, "stock_alert", body);
  const value = JSON.stringify({ fingerprint, sentAt: new Date().toISOString(), ...counts });
  await db.setting.upsert({ where: { key: SETTING_KEY }, update: { value }, create: { key: SETTING_KEY, value } });
  return { sent: true, recipients: to.phones.length + to.emails.length, ...counts };
}

/** When the last stock alert went out (for the inventory page). */
export async function lastStockAlert(): Promise<{ sentAt: Date; low: number; expiring: number } | null> {
  const row = await db.setting.findUnique({ where: { key: SETTING_KEY } });
  if (!row) return null;
  try {
    const v = JSON.parse(row.value) as { sentAt?: string; low?: number; expiring?: number };
    return v.sentAt ? { sentAt: new Date(v.sentAt), low: v.low ?? 0, expiring: v.expiring ?? 0 } : null;
  } catch {
    return null;
  }
}
