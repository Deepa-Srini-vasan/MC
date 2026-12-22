import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { walletBalance, walletLedger, WALLET_TYPE_LABEL } from "@/lib/payments/wallet";
import { GIFT_STATUS_LABEL, maskPhone } from "@/lib/payments/giftCards";
import { WalletAdjustForm } from "../../gift-cards/GiftCardForms";

const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");

/** Customer page: store wallet balance, ledger, staff adjustment and this customer's gift cards. */
export async function CustomerWalletCard({ userId, canAdjust }: { userId: string; canAdjust: boolean }) {
  const [balance, ledger, cards] = await Promise.all([
    walletBalance(userId),
    walletLedger(userId, 30),
    db.giftCard.findMany({
      where: { OR: [{ buyerId: userId }, { redeemedById: userId }], status: { not: "PENDING_PAYMENT" } },
      orderBy: { createdAt: "desc" }, take: 20,
      select: { id: true, last4: true, amountPaise: true, status: true, buyerId: true, redeemedById: true, recipientName: true, recipientPhone: true, createdAt: true, redeemedAt: true },
    }),
  ]);
  const orderNumbers = new Map(
    (await db.order.findMany({ where: { id: { in: ledger.map((e) => e.orderId).filter((x): x is string => !!x) } }, select: { id: true, number: true } })).map((o) => [o.id, o.number]),
  );
  return (
    <section className="card grid content-start gap-4 p-5" aria-labelledby="wallet-h">
      <h2 id="wallet-h" className="font-bold">Store wallet <span className="tnum ml-1 text-leaf-700">{rupees(balance, { decimals: true })}</span></h2>
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="grid content-start gap-3">
          {canAdjust ? <WalletAdjustForm id={userId} /> : <p className="text-sm text-ink-soft">Only an admin or manager can add or take away wallet money.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <caption className="sr-only">Wallet history</caption>
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="py-2">Date</th><th>Type</th><th>Note</th><th className="text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-line">
                {ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap py-2 pr-2">{date(e.createdAt)}</td>
                    <td className="pr-2 text-xs">{WALLET_TYPE_LABEL[e.type] ?? e.type}</td>
                    <td className="pr-2 text-ink-soft">
                      {e.note ?? "—"}
                      {e.orderId && orderNumbers.get(e.orderId) && <Link href={`/admin/orders/${e.orderId}`} className="block text-xs text-leaf-700 hover:underline">{orderNumbers.get(e.orderId)}</Link>}
                      {e.createdBy && <span className="block text-xs text-ink-faint">by {e.createdBy}</span>}
                    </td>
                    <td className={`tnum text-right font-semibold ${e.amountPaise < 0 ? "text-red-700" : "text-leaf-700"}`}>{e.amountPaise > 0 ? "+" : "−"}{rupees(Math.abs(e.amountPaise), { decimals: true })}</td>
                  </tr>
                ))}
                {ledger.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-ink-soft">No wallet activity yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="grid content-start gap-2">
          <h3 className="text-sm font-bold">Gift cards</h3>
          {cards.length === 0 && <p className="text-sm text-ink-soft">No gift cards bought or redeemed.</p>}
          <ul className="grid gap-2 text-sm">
            {cards.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                <span>
                  <b className="tnum">{rupees(g.amountPaise)}</b> <span className="font-mono text-xs">…{g.last4}</span>
                  <span className="block text-xs text-ink-faint">
                    {g.buyerId === userId ? `Bought for ${g.recipientName ?? "—"} (${maskPhone(g.recipientPhone)}) · ${date(g.createdAt)}` : `Redeemed ${date(g.redeemedAt)}`}
                  </span>
                </span>
                <span className="pill bg-leaf-100 text-leaf-800">{GIFT_STATUS_LABEL[g.status] ?? g.status}</span>
              </li>
            ))}
          </ul>
          <Link href="/admin/gift-cards" className="text-sm text-leaf-700 hover:underline">All gift cards →</Link>
        </div>
      </div>
    </section>
  );
}
