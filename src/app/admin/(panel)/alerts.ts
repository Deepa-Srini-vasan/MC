import { db } from "@/lib/core/db";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { nutritionMissing } from "@/lib/catalog/nutrition";
import { getGrievanceOfficer, hasGrievanceOfficer } from "@/lib/content/storeContent";

export type AdminAlert = { key: string; label: string; count: number; href: string; icon: string; tone: "peach" | "lilac" | "mint" | "butter" };

/** Flagged by the duplicate check, not yet cleared or cancelled. */
export const DUPLICATES_TO_CHECK = { duplicateCheck: "FLAGGED", status: { notIn: ["CANCELLED", "REFUNDED"] } };

/** Things waiting for someone, for the bell in the top bar and the dashboard's to-do card. Only areas the role can open. */
export async function adminAlerts(role: string): Promise<AdminAlert[]> {
  const can = (a: string) => ROLE_ACCESS[role]?.includes(a) ?? false;
  // Links to the orders list filtered by the "Possible duplicate" tag (shows cleared ones too only if re-tagged by hand).
  const dupHref = can("orders") ? await db.orderTag.findUnique({ where: { auto: "DUPLICATE" }, select: { id: true } }).then((t) => (t ? `/admin/orders?tag=${t.id}` : null)) : null;
  const zero = Promise.resolve(0);
  const [codConfirm, toPack, ndr, returns, reviews, b2bApps, quotes, questions, dups, chats, refunds] = await Promise.all([
    can("orders") ? db.order.count({ where: { status: "COD_CONFIRM" } }) : zero,
    can("orders") ? db.order.count({ where: { status: "CONFIRMED" } }) : zero,
    can("orders") ? db.order.count({ where: { ndrStatus: "OPEN" } }) : zero,
    can("orders") ? db.returnRequest.count({ where: { status: "REQUESTED" } }) : zero,
    can("reviews") ? db.review.count({ where: { approved: false } }) : zero,
    can("b2b") ? db.businessAccount.count({ where: { status: "PENDING" } }) : zero,
    can("b2b") ? db.quote.count({ where: { status: "REQUESTED" } }) : zero,
    can("reviews") ? db.productQuestion.count({ where: { status: "PENDING" } }) : zero,
    can("orders") ? db.order.count({ where: DUPLICATES_TO_CHECK }) : zero,
    can("customers") ? db.chatThread.count({ where: { status: "OPEN", awaitingReply: true } }) : zero,
    can("orders") ? db.order.count({ where: { paymentStatus: "REFUND_PENDING" } }) : zero,
  ]);
  // Launch gaps that need the client's own details (QA-138, QA-059).
  const [noNutrition, noGrievance] = await Promise.all([
    can("products") ? db.product.findMany({ where: { isActive: true }, select: { nutrition: true } }).then((ps) => ps.filter((p) => nutritionMissing(p.nutrition)).length) : zero,
    can("settings") ? getGrievanceOfficer().then((g) => (hasGrievanceOfficer(g) ? 0 : 1)) : zero,
  ]);
  const list: AdminAlert[] = [
    { key: "chats", label: "Store chats waiting for a reply", count: chats, href: "/admin/chats", icon: "chat", tone: "peach" },
    { key: "duplicates", label: "Possible duplicate orders to check", count: dups, href: dupHref ?? "/admin/orders?sort=priority", icon: "bag", tone: "peach" },
    { key: "refunds", label: "Refunds to send", count: refunds, href: "/admin/orders?pay=REFUND_PENDING", icon: "undo", tone: "peach" },
    { key: "cod", label: "COD orders to confirm", count: codConfirm, href: "/admin/orders?status=COD_CONFIRM", icon: "chat", tone: "peach" },
    { key: "pack", label: "Orders ready to pack", count: toPack, href: "/admin/pack", icon: "scan", tone: "lilac" },
    { key: "ndr", label: "Failed deliveries to act on", count: ndr, href: "/admin/shipments?tab=ndr", icon: "truck", tone: "peach" },
    { key: "returns", label: "Return requests to review", count: returns, href: "/admin/returns", icon: "undo", tone: "butter" },
    { key: "reviews", label: "Reviews to approve", count: reviews, href: "/admin/reviews", icon: "star", tone: "mint" },
    { key: "b2b", label: "Business applications", count: b2bApps, href: "/admin/b2b?status=PENDING", icon: "building", tone: "lilac" },
    { key: "quotes", label: "Quotes to price", count: quotes, href: "/admin/b2b/quotes", icon: "ticket", tone: "mint" },
    { key: "questions", label: "Product questions to answer", count: questions, href: "/admin/questions", icon: "help", tone: "mint" },
    { key: "nutrition", label: "Live products without nutrition values (from the pack label)", count: noNutrition, href: "/admin/products#nutrition-missing", icon: "help", tone: "butter" },
    { key: "grievance", label: "Grievance officer not set (required by law before launch)", count: noGrievance, href: "/admin/content#grievance", icon: "help", tone: "peach" },
  ];
  return list.filter((a) => a.count > 0);
}
