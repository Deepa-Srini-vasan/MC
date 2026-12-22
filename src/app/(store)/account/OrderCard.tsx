import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { AccountIcon, orderIconName } from "@/lib/content/accountIcons";
import { ReorderButton } from "../order/[number]/ReorderButton";

export type OrderCardData = {
  id: string;
  number: string;
  status: string;
  totalPaise: number;
  createdAt: Date;
  items: { productName: string; qty: number }[];
};

/** Steps of the little progress bar; an order on one of these statuses shows how far it has come. */
const STEPS = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"] as const;
const STEP_OF: Record<string, number> = { PENDING_PAYMENT: -1, COD_CONFIRM: 0, CONFIRMED: 0, PACKED: 1, SHIPPED: 2, DELIVERED: 3 };
const PILL: Record<string, string> = {
  DELIVERED: "bg-leaf-100 text-leaf-800",
  SHIPPED: "bg-sky-100 text-[#1d5f8f]",
  PACKED: "bg-grain-100 text-grain-700",
  CONFIRMED: "bg-grain-50 text-grain-700",
  COD_CONFIRM: "bg-grain-50 text-grain-700",
  PENDING_PAYMENT: "bg-orange-100 text-orange-800",
  CANCELLED: "bg-stone-100 text-stone-600",
};

/** One order as a card: what was bought, its status, a progress bar while it's on its way, and quick buttons. */
export async function OrderCard({ o, canCancel }: { o: OrderCardData; canCancel: boolean }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const status = t.dyn(`order.status.${o.status}`, undefined, ORDER_STATUS_LABEL[o.status] ?? o.status);
  const step = STEP_OF[o.status];
  return (
    <li className="group grid gap-4 rounded-[22px] bg-white p-5 shadow-[0_10px_22px_-14px_rgba(40,32,20,.35)] ring-1 ring-line/60 transition hover:-translate-y-0.5 hover:ring-leaf-500 sm:p-6">
      <div className="flex flex-wrap items-start gap-3">
        <Link href={`/order/${o.number}`} className="flex min-w-0 flex-1 basis-60 items-start gap-3">
          <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#fdf6e9]">
            <AccountIcon name={orderIconName(o.status)} className="h-8 w-8" />
          </span>
          <span className="grid min-w-0 gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <b className="group-hover:text-leaf-700">{o.number}</b>
              <span className={`pill ${PILL[o.status] ?? "bg-stone-100 text-stone-700"}`}>{status}</span>
            </span>
            <span className="line-clamp-2 break-words text-sm text-ink-soft">{o.items.map((i) => `${i.productName} × ${i.qty}`).join(", ")}</span>
            <span className="text-xs text-ink-faint">{formatDate(o.createdAt, locale)}</span>
          </span>
        </Link>
        <span className="tnum ml-auto text-lg font-bold">{rupees(o.totalPaise)}</span>
      </div>

      {step !== undefined && step >= 0 && (
        <ol className="grid grid-cols-4 gap-1.5" aria-label={status}>
          {STEPS.map((s, i) => (
            <li key={s} className="grid gap-1">
              <span className={`h-1.5 rounded-full ${i <= step ? "bg-gradient-to-r from-leaf-600 to-leaf-500" : "bg-line"}`} />
              <span className={`truncate text-[11px] font-semibold ${i <= step ? "text-leaf-800" : "text-ink-faint"}`}>{t.dyn(`order.status.${s}`, undefined, ORDER_STATUS_LABEL[s] ?? s)}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-3">
        <Link href={`/order/${o.number}`} className="btn-ghost rounded-full px-3.5 py-1.5 text-sm">{t("header.trackOrder")}</Link>
        <ReorderButton number={o.number} className="btn-ghost rounded-full px-3.5 py-1.5 text-sm" />
        {canCancel && <Link href={`/order/${o.number}/cancel`} className="ml-auto rounded-full px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50">{t("order.page.cancelOrder")}</Link>}
      </div>
    </li>
  );
}
