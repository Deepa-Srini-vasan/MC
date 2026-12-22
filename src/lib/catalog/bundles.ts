import type { Bundle } from "@prisma/client";
import { db } from "@/lib/core/db";
import { expandCategoryList } from "@/lib/catalog/categories";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { BUNDLE_ID_RE, boxNote, evaluateBox, isBundleLive, splitIds, BOX_TEXT, type BoxLine } from "@/lib/catalog/bundleMath";

/** Sold orders (same list as SALE_STATUSES in ./reports; not imported to avoid an import cycle with ./pricing). */
const SOLD = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "RETURN_REQUESTED"];

export * from "@/lib/catalog/bundleMath";

/**
 * Build-your-own box ("Snack box: any 5 for ₹499").
 *
 * A box is a group of cart lines that share a bundleKey (one key per box, made in the browser when
 * the box is added). The server never trusts the browser: every quote reloads the Bundle, checks it
 * is live, that the packs are eligible, visible and in stock, that the box holds exactly boxSize
 * units and no pack more than maxPerItem times. A box that fails gets no discount and a note.
 *
 * The box discount is spread over its lines (largest remainder, integer paise) and goes through
 * the same per-line discount channel as automatic offers, so GST on checkout, invoices, credit
 * notes and GSTR exports is worked out line by line and adds up to the paisa. On the order it is
 * stored like an offer: Order.offerDiscountPaise includes it and Order.offersApplied holds an entry
 * of type "BOX" (id = Bundle id) whose lines are keyed `${variantId}#${bundleKey}`.
 *
 * Rule for combining: packs in a box are left out of automatic offers and coupons (the box price is
 * the deal). Pay-online discount, Club points, wallet and free shipping still apply to the whole order.
 */

/** Live boxes for the storefront, in display order. */
export async function liveBundles(now = new Date()) {
  return db.bundle.findMany({
    where: { isActive: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export type BoxPack = {
  variantId: string;
  productId: string;
  slug: string;
  name: string;
  label: string;
  pricePaise: number;
  mrpPaise: number;
  netGrams: number;
  imageColor: string;
  imageUrl: string | null;
  milletType: string | null;
  stock: number;
};

/** Packs that can go in this box right now: eligible, on sale, visible and in stock (sellable batches only). */
export async function eligiblePacks(b: Pick<Bundle, "categoryIds" | "productIds">, opts: { includeOutOfStock?: boolean } = {}): Promise<BoxPack[]> {
  const productIds = splitIds(b.productIds);
  const categoryIds = splitIds(await expandCategoryList(b.categoryIds)); // main categories include their sub-categories
  if (!productIds.length && !categoryIds.length) return [];
  const now = new Date();
  const products = await db.product.findMany({
    where: { AND: [visibleProductWhere(now), { OR: [{ id: { in: productIds } }, { categoryId: { in: categoryIds } }] }] },
    orderBy: [{ isBestSeller: "desc" }, { name: "asc" }],
    include: {
      variants: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        include: { batches: { where: { qtyOnHand: { gt: 0 }, expiryDate: { gt: now }, recalledAt: null }, select: { qtyOnHand: true } } },
      },
    },
  });
  const out: BoxPack[] = [];
  for (const p of products) {
    for (const v of p.variants) {
      const stock = v.batches.reduce((s, x) => s + x.qtyOnHand, 0);
      if (stock <= 0 && !opts.includeOutOfStock) continue;
      out.push({
        variantId: v.id, productId: p.id, slug: p.slug, name: p.name, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise,
        netGrams: v.netGrams, imageColor: p.imageColor, imageUrl: p.imageUrl, milletType: p.milletType, stock,
      });
    }
  }
  return out;
}

/** One box on a quote. `lines` is the discount per line key (for the order's per-line split). */
export type QuoteBox = {
  bundleKey: string;
  bundleId: string;
  slug: string | null;
  name: string;
  complete: boolean;
  units: number;
  boxSize: number;
  sumPaise: number;
  discountPaise: number;
  lines: Record<string, number>;
  note: string | null;
};

/**
 * Validates and prices every box in a cart. `lines` are the priced box lines (after stock checks);
 * `unavailable` marks boxes that lost a pack (out of stock / hidden), which makes them incomplete.
 */
export async function evaluateCartBoxes(
  groups: Map<string, { bundleId: string; lines: BoxLine[]; lostUnits: boolean }>,
  now = new Date(),
): Promise<{ boxes: QuoteBox[]; perLine: Record<string, number>; discountPaise: number }> {
  const ids = [...new Set([...groups.values()].map((g) => g.bundleId).filter((id) => BUNDLE_ID_RE.test(id)))];
  const bundles = ids.length
    ? await Promise.all((await db.bundle.findMany({ where: { id: { in: ids } } })).map(async (b) => ({ ...b, categoryIds: await expandCategoryList(b.categoryIds) })))
    : [];
  const byId = new Map(bundles.map((b) => [b.id, b]));
  const boxes: QuoteBox[] = [];
  const perLine: Record<string, number> = {};
  let discountPaise = 0;
  for (const [bundleKey, g] of groups) {
    const b = byId.get(g.bundleId);
    const units = g.lines.reduce((s, l) => s + l.qty, 0);
    const sumPaise = g.lines.reduce((s, l) => s + l.linePaise, 0);
    if (!b) {
      boxes.push({ bundleKey, bundleId: g.bundleId, slug: null, name: "Box", complete: false, units, boxSize: 0, sumPaise, discountPaise: 0, lines: {}, note: BOX_TEXT.missing });
      continue;
    }
    const r = evaluateBox(b, g.lines, now);
    const note = r.complete ? null : g.lostUnits && r.check.ok === false && r.check.reason === "short" ? BOX_TEXT.unavailable : boxNote(b, r.check);
    boxes.push({
      bundleKey, bundleId: b.id, slug: isBundleLive(b, now) ? b.slug : null, name: b.name, complete: r.complete, units, boxSize: b.boxSize,
      sumPaise, discountPaise: r.discountPaise, lines: r.perLine, note,
    });
    for (const [k, v] of Object.entries(r.perLine)) perLine[k] = (perLine[k] ?? 0) + v;
    discountPaise += r.discountPaise;
  }
  return { boxes, perLine, discountPaise };
}

/** Admin stats per box from sold orders: boxes sold (distinct bundleKeys), revenue (box lines, before the saving) and savings given. */
export async function bundleStats(bundleIds?: string[]) {
  const items = await db.orderItem.findMany({
    where: { bundleId: bundleIds ? { in: bundleIds } : { not: null }, order: { status: { in: SOLD } } },
    select: { bundleId: true, bundleKey: true, linePaise: true, order: { select: { offersApplied: true } } },
  });
  const out = new Map<string, { boxes: number; grossPaise: number; savingPaise: number; revenuePaise: number }>();
  const seen = new Set<string>();
  for (const i of items) {
    if (!i.bundleId) continue;
    const s = out.get(i.bundleId) ?? { boxes: 0, grossPaise: 0, savingPaise: 0, revenuePaise: 0 };
    s.grossPaise += i.linePaise;
    const key = `${i.bundleId}:${i.bundleKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      s.boxes++;
      try {
        const applied = JSON.parse(i.order.offersApplied ?? "[]") as { type?: string; id?: string; bundleKey?: string; discountPaise?: number }[];
        const entry = applied.find((a) => a.type === "BOX" && a.id === i.bundleId && a.bundleKey === i.bundleKey);
        s.savingPaise += Math.max(0, Math.round(Number(entry?.discountPaise) || 0));
      } catch {}
    }
    out.set(i.bundleId, s);
  }
  for (const s of out.values()) s.revenuePaise = s.grossPaise - s.savingPaise;
  return out;
}

/** Box name per bundleKey on an order (from its BOX entries, else the Bundle; "Box" if neither is found). */
export async function orderBoxNames(order: { offersApplied: string | null; items: { bundleId: string | null; bundleKey: string | null }[] }) {
  const names = new Map<string, string>();
  try {
    const applied = JSON.parse(order.offersApplied ?? "[]");
    if (Array.isArray(applied)) for (const a of applied) if (a?.type === "BOX" && typeof a.bundleKey === "string") names.set(a.bundleKey, String(a.name ?? "Box"));
  } catch {}
  const missing = order.items.filter((i) => i.bundleKey && !names.has(i.bundleKey));
  const ids = [...new Set(missing.map((i) => i.bundleId).filter((x): x is string => !!x))];
  const rows = ids.length ? await db.bundle.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  for (const i of missing) names.set(i.bundleKey!, rows.find((r) => r.id === i.bundleId)?.name ?? "Box");
  return names;
}
