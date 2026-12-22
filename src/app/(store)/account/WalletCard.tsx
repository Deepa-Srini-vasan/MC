import { AccountIcon } from "@/lib/content/accountIcons";
import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { walletBalance, walletLedger, WALLET_TYPE_LABEL } from "@/lib/payments/wallet";
import { GIFT_STATUS_LABEL } from "@/lib/payments/giftCards";
import { RedeemBox } from "../gift-cards/RedeemBox";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { rich } from "./rich";

/** Account page: store wallet balance, last 20 entries, redeem box and gift cards bought. */
export async function WalletCard({ userId }: { userId: string }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const short = (d: Date) => formatDate(d, locale);
  const [balance, ledger, bought] = await Promise.all([
    walletBalance(userId),
    walletLedger(userId, 20),
    db.giftCard.findMany({
      where: { buyerId: userId, status: { not: "PENDING_PAYMENT" } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, amountPaise: true, status: true, last4: true, recipientName: true, sendAt: true, sentAt: true, createdAt: true, expiresAt: true },
    }),
  ]);
  return (
    <section id="wallet" className="card grid scroll-mt-24 gap-3 p-5" aria-labelledby="wallet-h">
      <span id="wallet-h" className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-soft"><AccountIcon name="wallet" className="h-6 w-6" />{t("account.wallet.title")}</span>
      <span className="tnum text-3xl font-bold text-leaf-800">{rupees(balance, { decimals: true })}</span>
      <span className="text-sm text-ink-soft">{t("account.wallet.note")}</span>
      <details className="rounded-lg border border-line p-3">
        <summary className="cursor-pointer text-sm font-bold text-leaf-700">{t("account.wallet.redeem")}</summary>
        <div className="mt-2"><RedeemBox compact /></div>
      </details>
      {ledger.length > 0 && (
        <ul className="grid gap-1 border-t border-line pt-2 text-xs" aria-label={t("account.wallet.historyAria")}>
          {ledger.map((e) => (
            <li key={e.id} className="flex justify-between gap-2">
              <span className="text-ink-soft">{e.note ?? t.dyn(`account.wallet.types.${e.type}`, undefined, WALLET_TYPE_LABEL[e.type] ?? e.type)}<span className="block text-ink-faint">{short(e.createdAt)}</span></span>
              <span className={`tnum shrink-0 font-semibold ${e.amountPaise < 0 ? "text-ink-soft" : "text-leaf-700"}`}>{e.amountPaise > 0 ? "+" : "−"}{rupees(Math.abs(e.amountPaise), { decimals: true })}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 border-t border-line pt-3">
        <div className="flex items-center justify-between gap-2">
          <b className="text-sm">{t("account.wallet.sentTitle")}</b>
          <Link href="/gift-cards" className="shrink-0 text-sm font-bold text-leaf-700 underline">{t("account.wallet.sendOne")}</Link>
        </div>
        {bought.length === 0 && <p className="text-xs text-ink-soft">{t("account.wallet.noneSent")}</p>}
        <ul className="grid gap-1 text-xs">
          {bought.map((g) => (
            <li key={g.id} className="flex justify-between gap-2">
              <span>
                {rich(t("account.wallet.forName", { name: g.recipientName ?? "—" }), { amount: <b className="tnum">{rupees(g.amountPaise)}</b> })}
                <span className="block text-ink-faint">
                  {g.sentAt ? t("account.wallet.sentOn", { date: short(g.sentAt) }) : g.sendAt ? t("account.wallet.sendsOn", { date: short(g.sendAt) }) : t("account.wallet.boughtOn", { date: short(g.createdAt) })}
                  {g.last4 !== "----" ? ` · ${t("account.wallet.codeEnding", { last4: g.last4 })}` : ""}
                </span>
              </span>
              <span className="pill h-max bg-leaf-100 text-leaf-800">{t.dyn(`account.wallet.giftStatus.${g.status}`, undefined, GIFT_STATUS_LABEL[g.status] ?? g.status)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
