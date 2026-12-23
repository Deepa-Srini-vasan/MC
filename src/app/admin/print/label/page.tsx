import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { Barcode } from "@/components/Barcode";
import { BRAND, fromAddress, ordersForPrint, parseIds } from "../orders";
import { codBalancePaise } from "@/lib/orders/codRisk";

export const metadata = { title: "Shipping labels" };

const kg = (grams: number) => `${(grams / 1000).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;

export default async function ShippingLabels({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const ids = parseIds(await searchParams);
  const [orders, from] = await Promise.all([ids.length ? ordersForPrint(ids) : [], fromAddress()]);

  return (
    <div className="p-4 sm:p-8 print:p-0">
      {/* 4 x 6 inch thermal label, one per page. */}
      <style>{`@page { size: 4in 6in; margin: 0; }`}</style>
      <div className="mx-auto mb-6 flex max-w-[4in] flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
        {orders.length > 0 && <PrintButton />}
      </div>
      {orders.length === 0 && <p className="card mx-auto max-w-md p-6 text-center text-ink-soft">No orders found.</p>}
      {orders.map((o, idx) => {
        const grams = o.items.reduce((s, i) => s + i.qty * i.variant.weightGrams, 0);
        const units = o.items.reduce((s, i) => s + i.qty, 0);
        const cod = o.paymentMethod === "COD";
        // The label can't grow: long addresses and COD parcels use smaller text so the return address at the bottom still fits.
        const business = o.business?.businessName && o.business.businessName !== o.shipName ? o.business.businessName : "";
        const tight = cod || `${business}${o.shipName}${o.shipLine1}${o.shipLine2 ?? ""}`.length > 70;
        return (
          <article
            key={o.id}
            className={`mx-auto mb-8 flex h-[6in] w-full max-w-[4in] flex-col overflow-hidden border-2 border-ink text-ink print:mb-0 print:border-0 ${idx < orders.length - 1 ? "print:break-after-page" : ""}`}
          >
            <div className="flex items-center justify-between border-b-2 border-ink px-3 py-2">
              <span className="font-display text-lg font-bold">{BRAND}</span>
              <span className={`px-2 py-1 text-sm font-bold ${cod ? "bg-ink text-white" : "border-2 border-ink"}`}>{cod ? "COD" : "PREPAID"}</span>
            </div>
            <div className={`flex-1 border-b-2 border-ink px-3 ${tight ? "py-1.5" : "py-3"}`}>
              <p className="text-xs font-semibold uppercase">Ship to</p>
              <p className={`${tight ? "text-base" : "text-xl"} font-bold leading-tight`}>{business ? <>{business}<br /></> : null}{o.shipName}</p>
              <p className={`mt-1 ${tight ? "text-sm leading-tight" : "text-base leading-snug"}`}>{o.shipLine1}{o.shipLine2 ? <>{tight ? ", " : <br />}{o.shipLine2}</> : null}<br />{o.shipCity}, {o.shipState}</p>
              <p className={`font-bold tracking-wider ${tight ? "text-2xl" : "mt-1 text-3xl"}`}>{o.shipPincode}</p>
              <p className="text-base font-semibold">Ph: {o.shipPhone}</p>
            </div>
            {cod && (
              <div className="border-b-2 border-ink bg-ink px-3 py-1 text-white">
                <p className="text-xs font-semibold uppercase">Collect cash on delivery</p>
                {/* Partial COD: the advance paid online is not collected again. */}
                <p className="text-xl font-bold leading-tight">{rupees(codBalancePaise(o), { decimals: true })}</p>
                {o.amountPaidPaise > 0 && <p className="text-xs">Order {rupees(o.totalPaise, { decimals: true })} · already paid {rupees(o.amountPaidPaise, { decimals: true })}</p>}
              </div>
            )}
            <div className="grid grid-cols-2 border-b-2 border-ink text-sm">
              <div className="border-r-2 border-ink px-3 py-2">
                <p className="text-xs uppercase">Order</p>
                <Barcode value={o.number} height={34} module={1} className="mt-1" />
                <p className="text-xs">{o.createdAt.toLocaleDateString("en-IN")}</p>
              </div>
              <div className="px-3 py-2">
                <p className="text-xs uppercase">Weight</p>
                <p className="text-base font-bold">{kg(grams)}</p>
                <p className="text-xs">{units} unit{units === 1 ? "" : "s"}</p>
              </div>
            </div>
            <div className="border-b-2 border-ink px-3 py-2 text-sm">
              <p className="text-xs uppercase">Courier / AWB</p>
              {o.awb ? (
                <>
                  <p className="font-semibold">{o.courier}</p>
                  <Barcode value={o.awb} height={tight ? 40 : 56} className="mt-1 w-full" />
                </>
              ) : (
                <p className="text-ink-soft">Not booked yet</p>
              )}
            </div>
            <div className="shrink-0 px-3 py-1.5 text-xs leading-tight">
              <p className="font-semibold uppercase">From (return address)</p>
              <p>{from.name}, {from.address}</p>
            </div>
          </article>
        );
      })}
    </div>
  );
}
