import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { toCsv, inr } from "@/lib/core/csv";
import { logActivity } from "@/lib/core/audit";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10) : "");

/**
 * Gift card and wallet liability for the accountant: every active, unredeemed gift card and every
 * customer wallet with money in it, as of now. Codes are never included (only the last 4 characters).
 */
export async function GET() {
  const staff = await requireStaff("customers");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const [cards, sums] = await Promise.all([
    db.giftCard.findMany({ where: { status: "ACTIVE", redeemedAt: null }, orderBy: { createdAt: "asc" }, include: { buyer: { select: { name: true, phone: true } } } }),
    db.walletEntry.groupBy({ by: ["userId"], _sum: { amountPaise: true } }),
  ]);
  const holders = sums.filter((s) => (s._sum.amountPaise ?? 0) > 0);
  const users = holders.length ? await db.user.findMany({ where: { id: { in: holders.map((h) => h.userId) } }, select: { id: true, name: true, phone: true } }) : [];
  const byId = new Map(users.map((u) => [u.id, u]));

  const rows: (string | number | null)[][] = [];
  let cardTotal = 0;
  for (const c of cards) {
    cardTotal += c.amountPaise;
    rows.push(["Gift card (not redeemed)", `…${c.last4}`, c.buyer ? c.buyer.name ?? c.buyer.phone : `Goodwill (${c.issuedBy ?? "staff"})`, c.recipientName, day(c.paidAt ?? c.createdAt), day(c.expiresAt), c.paymentRef, inr(c.amountPaise)]);
  }
  let walletTotal = 0;
  for (const h of holders) {
    const amt = h._sum.amountPaise ?? 0;
    walletTotal += amt;
    const u = byId.get(h.userId);
    rows.push(["Store wallet balance", "", u ? u.name ?? u.phone : h.userId, u?.phone ?? "", "", "", "", inr(amt)]);
  }
  rows.push(["TOTAL gift cards", "", "", "", "", "", "", inr(cardTotal)]);
  rows.push(["TOTAL wallets", "", "", "", "", "", "", inr(walletTotal)]);
  rows.push(["TOTAL liability", "", "", "", "", "", "", inr(cardTotal + walletTotal)]);

  const csv = toCsv(["Type", "Card", "Bought by / customer", "Recipient / mobile", "Bought on", "Expires on", "Payment ref", "Amount (₹)"], rows);
  await logActivity(staff.phone, "customers", "exported gift card liability CSV", { detail: `${cards.length} cards · ${holders.length} wallets` });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gift_card_wallet_liability_${day(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
