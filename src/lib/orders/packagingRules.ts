/**
 * Packaging-material stock rules (pure; tested in packaging.test.ts). Database work: src/lib/orders/packaging.ts.
 *
 * Each material can be used per pack (PackagingUse: units per pack of a variant, e.g. one pouch) and/or
 * once per parcel (perOrder, e.g. one box, a length of tape, a thank-you card). When an order is packed
 * its packaging is taken off stock once; it isn't put back if the order is later cancelled (it was used).
 */

export const PACKAGING_REASON = {
  RECEIVE: { label: "Received", cls: "bg-leaf-100 text-leaf-800" },
  USE: { label: "Used in packing", cls: "bg-line text-ink" },
  ADJUST: { label: "Count correction", cls: "bg-grain-100 text-grain-700" },
  DAMAGE: { label: "Damaged / wasted", cls: "bg-red-50 text-red-700" },
} as const;
export type PackagingReason = keyof typeof PACKAGING_REASON;

export const PKG_LIMITS = { name: 60, unit: 12, qty: 1_000_000, perPack: 1000, note: 300 };

type Use = { materialId: string; variantId: string; qtyPerUnit: number };
type Material = { id: string; perOrder: number; isActive: boolean };

/** Units of each material an order needs: per-pack uses × packs, plus each active material's per-parcel amount. */
export function packagingNeeded(items: { variantId: string; qty: number }[], uses: Use[], materials: Material[]): Map<string, number> {
  const active = new Set(materials.filter((m) => m.isActive).map((m) => m.id));
  const need = new Map<string, number>();
  const add = (id: string, n: number) => { if (n > 0 && active.has(id)) need.set(id, (need.get(id) ?? 0) + n); };
  for (const it of items) for (const u of uses) if (u.variantId === it.variantId) add(u.materialId, u.qtyPerUnit * it.qty);
  if (items.length) for (const m of materials) add(m.id, m.perOrder);
  return need;
}

/** Days the stock lasts at the last 30 days' rate; null when nothing was used. */
export function daysOfCover(onHand: number, used30: number): number | null {
  if (used30 <= 0) return null;
  return Math.max(0, Math.floor(onHand / (used30 / 30)));
}

export type PkgState = "short" | "out" | "low" | "ok";
export function stockState(m: { onHand: number; reorderAt: number }): PkgState {
  if (m.onHand < 0) return "short";
  if (m.onHand === 0) return "out";
  if (m.onHand <= m.reorderAt) return "low";
  return "ok";
}

/** Validates the material form; returns cleaned values or the first problem. */
export function cleanMaterial(input: Record<string, string>): { ok: { name: string; unit: string; reorderAt: number; perOrder: number; costPaise: number | null; sortOrder: number } } | { error: string } {
  const name = (input.name ?? "").trim().replace(/\s+/g, " ");
  const unit = (input.unit ?? "").trim().toLowerCase() || "pcs";
  const int = (k: string, max: number) => {
    const raw = (input[k] ?? "").trim();
    if (raw === "") return 0;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
  };
  if (name.length < 2 || name.length > PKG_LIMITS.name) return { error: `Name: 2 to ${PKG_LIMITS.name} characters` };
  if (unit.length > PKG_LIMITS.unit || !/^[a-z. ]+$/.test(unit)) return { error: "Unit: a short word like pcs, m or roll" };
  const reorderAt = int("reorderAt", PKG_LIMITS.qty);
  const perOrder = int("perOrder", PKG_LIMITS.perPack);
  const sortOrder = int("sortOrder", 999);
  if (reorderAt === null) return { error: "Alert level must be a whole number, 0 or more" };
  if (perOrder === null) return { error: "Per parcel must be a whole number from 0 to 1000" };
  if (sortOrder === null) return { error: "Order must be a whole number from 0 to 999" };
  const costRaw = (input.cost ?? "").trim();
  let costPaise: number | null = null;
  if (costRaw) {
    const c = Number(costRaw);
    if (!(c > 0) || c > 100000 || !/^\d+(\.\d{1,2})?$/.test(costRaw)) return { error: "Cost per unit: an amount in rupees above ₹0, or leave it empty" };
    costPaise = Math.round(c * 100);
  }
  return { ok: { name, unit, reorderAt, perOrder, costPaise, sortOrder } };
}

/** "pouch × 3 · box × 1" for an order note. */
export const usageNote = (rows: { name: string; unit: string; qty: number }[]) =>
  rows.map((r) => `${r.name} × ${r.qty}${r.unit === "pcs" ? "" : ` ${r.unit}`}`).join(" · ");
