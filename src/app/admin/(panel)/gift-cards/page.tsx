import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { ci, db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { GIFT_STATUS_LABEL, maskPhone, outstandingGiftCards, validityMonths } from "@/lib/payments/giftCards";
import { totalWalletBalances } from "@/lib/payments/wallet";
import { pageGuard } from "../guard";
import { CancelForm, GoodwillForm, ResendForm } from "./GiftCardForms";

export const metadata = { title: "Gift cards & wallet" };
export const dynamic = "force-dynamic";

const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const STATUSES = ["ACTIVE", "REDEEMED", "PENDING_PAYMENT", "CANCELLED", "EXPIRED"];
const PILL: Record<string, string> = {
  ACTIVE: "bg-leaf-100 text-leaf-800", REDEEMED: "bg-line text-ink-soft", PENDING_PAYMENT: "bg-grain-100 text-grain-700",
  CANCELLED: "bg-red-100 text-red-800", EXPIRED: "bg-grain-100 text-grain-700",
};

export default async function GiftCardsAdmin({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const me = await pageGuard("customers");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const status = STATUSES.includes(sp.status ?? "") ? sp.status! : "";
  const canMoney = ["ADMIN", "MANAGER"].includes(me.role);

  const where: Prisma.GiftCardWhereInput = { ...(status ? { status } : { status: { not: "PENDING_PAYMENT" } }) };
  if (q) {
    const digits = q.replace(/\D/g, "");
    where.OR = [
      { last4: q.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(-4) || "__none__" },
      { recipientName: ci(q) },
      ...(digits.length >= 4 ? [{ recipientPhone: { contains: digits } }, { buyer: { phone: { contains: digits } } }] : []),
      { buyer: { name: ci(q) } },
      { paymentRef: q },
    ];
  }
  const monthStart = new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7) + "-01T00:00:00+05:30");
  const [cards, sold, outstanding, walletTotal, redeemedMonth, months, holders] = await Promise.all([
    db.giftCard.findMany({
      where, orderBy: { createdAt: "desc" }, take: 100,
      include: { buyer: { select: { id: true, name: true, phone: true } }, redeemedBy: { select: { id: true, name: true, phone: true } } },
    }),
    db.giftCard.aggregate({ where: { paidAt: { not: null } }, _sum: { amountPaise: true }, _count: { _all: true } }),
    outstandingGiftCards(),
    totalWalletBalances(),
    db.giftCard.aggregate({ where: { status: "REDEEMED", redeemedAt: { gte: monthStart } }, _sum: { amountPaise: true }, _count: { _all: true } }),
    validityMonths(),
    db.walletEntry.groupBy({ by: ["userId"], _sum: { amountPaise: true } }),
  ]);
  const walletHolders = holders.filter((h) => (h._sum.amountPaise ?? 0) > 0).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Gift cards &amp; wallet</h1>
          <p className="max-w-3xl text-sm text-ink-soft">
            Gift cards are vouchers: sold without GST (GST is on the invoice when the money is spent). Redeemed cards go into the customer&apos;s
            store wallet, which pays for orders at checkout. Cards are valid {months} months from delivery; wallet money doesn&apos;t expire.
          </p>
        </div>
        <a href="/api/admin/gift-cards/export" className="btn-ghost">Download liability CSV</a>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Gift card totals">
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Sold (paid)</p><p className="tnum mt-1 text-xl font-bold">{rupees(sold._sum.amountPaise ?? 0)}</p><p className="text-xs text-ink-faint">{sold._count._all} card{sold._count._all === 1 ? "" : "s"}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Outstanding liability</p><p className="tnum mt-1 text-xl font-bold">{rupees(outstanding.amountPaise + walletTotal, { decimals: true })}</p><p className="text-xs text-ink-faint">{rupees(outstanding.amountPaise)} in {outstanding.count} active card{outstanding.count === 1 ? "" : "s"} + {rupees(walletTotal, { decimals: true })} in {walletHolders} wallet{walletHolders === 1 ? "" : "s"}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Redeemed this month</p><p className="tnum mt-1 text-xl font-bold">{rupees(redeemedMonth._sum.amountPaise ?? 0)}</p><p className="text-xs text-ink-faint">{redeemedMonth._count._all} card{redeemedMonth._count._all === 1 ? "" : "s"}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Customer wallets</p><p className="tnum mt-1 text-xl font-bold">{rupees(walletTotal, { decimals: true })}</p><p className="text-xs text-ink-faint">Adjust from a customer&apos;s page</p></div>
      </section>

      {canMoney && (
        <section className="card grid gap-3 p-5" aria-labelledby="gw-h">
          <h2 id="gw-h" className="font-bold">Issue a goodwill gift card</h2>
          <p className="text-sm text-ink-soft">No payment is taken. The card is sent on WhatsApp straight away and recorded in the activity log with your reason.</p>
          <GoodwillForm />
        </section>
      )}

      <section className="card overflow-x-auto" aria-labelledby="list-h">
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5">
          <h2 id="list-h" className="font-bold">Gift cards{cards.length === 100 && <span className="ml-2 text-sm font-normal text-ink-faint">(latest 100)</span>}</h2>
          <form className="flex flex-wrap items-end gap-2" role="search">
            <div><label htmlFor="gq" className="label">Search</label><input id="gq" name="q" defaultValue={q} className="input py-1.5" placeholder="Last 4, name, mobile, payment id" /></div>
            <div>
              <label htmlFor="gs" className="label">Status</label>
              <select id="gs" name="status" defaultValue={status} className="input py-1.5">
                <option value="">All paid</option>
                {STATUSES.map((s) => <option key={s} value={s}>{GIFT_STATUS_LABEL[s]}</option>)}
              </select>
            </div>
            <button className="btn-ghost py-1.5">Filter</button>
            {(q || status) && <Link href="/admin/gift-cards" className="text-sm text-leaf-700 underline">Clear</Link>}
          </form>
        </div>
        <table className="mt-3 w-full min-w-[900px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-5 py-2">Code</th><th>Amount</th><th>Status</th><th>Bought by</th><th>Recipient</th><th>Dates</th><th className="px-5">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {cards.map((c) => (
              <tr key={c.id} className="align-top">
                <td className="px-5 py-2.5 font-mono">…{c.last4}</td>
                <td className="tnum font-semibold">{rupees(c.amountPaise)}</td>
                <td><span className={`pill ${PILL[c.status] ?? "bg-line"}`}>{GIFT_STATUS_LABEL[c.status] ?? c.status}</span></td>
                <td>
                  {c.buyer ? <Link href={`/admin/customers/${c.buyer.id}`} className="text-leaf-700 hover:underline">{c.buyer.name ?? c.buyer.phone}</Link> : <span className="text-ink-soft">Goodwill</span>}
                  {c.issuedBy && <span className="block text-xs text-ink-faint">Issued by {c.issuedBy}</span>}
                  {c.paymentRef && <span className="block font-mono text-xs text-ink-faint">{c.paymentRef}</span>}
                </td>
                <td>
                  {c.recipientName ?? "—"}<span className="tnum block text-xs text-ink-faint">{maskPhone(c.recipientPhone)}</span>
                  {c.redeemedBy && <span className="block text-xs">Redeemed by <Link href={`/admin/customers/${c.redeemedBy.id}`} className="text-leaf-700 hover:underline">{c.redeemedBy.name ?? c.redeemedBy.phone}</Link></span>}
                </td>
                <td className="text-xs">
                  <span className="block">Bought {date(c.paidAt ?? c.createdAt)}</span>
                  <span className="block">{c.sentAt ? `Sent ${date(c.sentAt)}` : c.sendAt ? `Sends ${date(c.sendAt)}` : "Not sent"}</span>
                  {c.redeemedAt ? <span className="block">Redeemed {date(c.redeemedAt)}</span> : <span className="block text-ink-faint">Expires {date(c.expiresAt)}</span>}
                </td>
                <td className="grid gap-1 px-5 py-2">
                  {c.status === "ACTIVE" && <ResendForm id={c.id} />}
                  {c.status === "ACTIVE" && canMoney && <CancelForm id={c.id} />}
                </td>
              </tr>
            ))}
            {cards.length === 0 && <tr><td colSpan={7} className="px-5 py-6 text-center text-ink-soft">No gift cards {q || status ? "match these filters" : "yet"}.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
