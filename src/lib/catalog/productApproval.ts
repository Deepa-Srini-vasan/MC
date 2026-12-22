import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { type Changes, PRODUCT_FIELDS, VARIANT_FIELDS, changeSummary, mergeChanges, reviveChanges } from "@/lib/catalog/productApprovalRules";

/** Product approval workflow (rules in productApprovalRules.ts). */
export class ApprovalError extends Error {}

/** Whether this staff member's changes to live products must wait for an admin. */
export async function needsApproval(user: { role: string }) {
  if (user.role === "ADMIN") return false;
  return (await getSettings()).productApprovalOn === 1;
}

const parse = (s: string): Changes => { try { return JSON.parse(s) as Changes; } catch { return {}; } };

/** Adds a change to the product's (or pack size's) open request, or opens one. Returns the request id, or null when nothing is left to ask. */
export async function submitChange(input: { productId: string; variantId?: string | null; changes: Changes; before: Changes; actor: string }) {
  const variantId = input.variantId ?? null;
  return db.$transaction(async (tx) => {
    const open = await tx.productChange.findFirst({ where: { productId: input.productId, variantId, status: "PENDING" } });
    if (open) {
      const m = mergeChanges({ changes: parse(open.changes), before: parse(open.before) }, input);
      if (!Object.keys(m.changes).length) {
        await tx.productChange.update({ where: { id: open.id }, data: { status: "WITHDRAWN", decidedBy: input.actor, decidedAt: new Date(), note: "Everything was put back as it was" } });
        return null;
      }
      await tx.productChange.update({ where: { id: open.id }, data: { changes: JSON.stringify(m.changes), before: JSON.stringify(m.before), submittedBy: input.actor } });
      return open.id;
    }
    if (!Object.keys(input.changes).length) return null;
    const c = await tx.productChange.create({ data: { productId: input.productId, variantId, changes: JSON.stringify(input.changes), before: JSON.stringify(input.before), submittedBy: input.actor } });
    return c.id;
  });
}

export async function pendingCount() {
  return db.productChange.count({ where: { status: "PENDING" } });
}

/** Applies a pending request. Values changed meanwhile by someone else are overwritten (the reviewer sees a warning first). */
export async function approveChange(id: string, actor: string) {
  return db.$transaction(async (tx: Prisma.TransactionClient) => {
    const c = await tx.productChange.findUnique({ where: { id }, include: { product: { select: { id: true, name: true, slug: true } } } });
    if (!c || c.status !== "PENDING") throw new ApprovalError("This request was already dealt with");
    const changes = parse(c.changes);
    const data = reviveChanges(changes);
    if (c.variantId) {
      const v = await tx.variant.findUnique({ where: { id: c.variantId } });
      if (!v) throw new ApprovalError("That pack size no longer exists");
      const price = (data.pricePaise as number | undefined) ?? v.pricePaise;
      const mrp = (data.mrpPaise as number | undefined) ?? v.mrpPaise;
      if (price <= 0 || mrp < price) throw new ApprovalError("The price would be above the MRP: ask for a corrected change");
      await tx.variant.update({ where: { id: c.variantId }, data });
    } else {
      if (typeof data.slug === "string" && (await tx.product.findFirst({ where: { slug: data.slug, NOT: { id: c.productId } }, select: { id: true } }))) {
        throw new ApprovalError("Another product now uses that web address (slug): reject this and ask for a new one");
      }
      await tx.product.update({ where: { id: c.productId }, data });
    }
    await tx.productChange.update({ where: { id }, data: { status: "APPROVED", decidedBy: actor, decidedAt: new Date() } });
    const product = await tx.product.findUniqueOrThrow({ where: { id: c.productId }, select: { name: true, slug: true } });
    return { product, productId: c.productId, summary: changeSummary(changes, parse(c.before), c.variantId ? VARIANT_FIELDS : PRODUCT_FIELDS), submittedBy: c.submittedBy };
  });
}

export async function closeChange(id: string, actor: string, how: "REJECTED" | "WITHDRAWN", note: string | null) {
  const c = await db.productChange.findUnique({ where: { id }, include: { product: { select: { name: true, slug: true } } } });
  if (!c || c.status !== "PENDING") throw new ApprovalError("This request was already dealt with");
  if (how === "WITHDRAWN" && c.submittedBy !== actor) throw new ApprovalError("Only the person who asked can withdraw it");
  await db.productChange.update({ where: { id }, data: { status: how, decidedBy: actor, decidedAt: new Date(), note } });
  return { product: c.product, productId: c.productId, summary: changeSummary(parse(c.changes), parse(c.before), c.variantId ? VARIANT_FIELDS : PRODUCT_FIELDS), submittedBy: c.submittedBy };
}

export { parse as parseChanges };
