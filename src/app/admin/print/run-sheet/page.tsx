import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { FROM_ADDRESS } from "../orders";
import { rupees } from "@/lib/core/money";
import { codToCollect } from "@/lib/shipping/localDelivery";
import { dayLabel, isYmd, istParts, timeRange } from "@/lib/shipping/localSlots";

export const metadata = { title: "Run sheet" };

/** A rider's run sheet for a day (or every rider's): address, phone, COD to collect, items, signature column. */
export default async function RunSheet({ searchParams }: { searchParams: Promise<{ date?: string; rider?: string }> }) {
  const me = await pageGuard("delivery");
  if (!ROLE_ACCESS[me.role]?.includes("orders")) redirect("/admin/local-deliveries/rider");
  const sp = await searchParams;
  const date = sp.date && isYmd(sp.date) ? sp.date : istParts(new Date()).ymd;
  const riderId = typeof sp.rider === "string" && /^[a-z0-9]{10,40}$/i.test(sp.rider) ? sp.rider : null;
  const orders = await db.order.findMany({
    where: { deliveryMode: "LOCAL", slotDate: date, status: { in: ["CONFIRMED", "PACKED", "SHIPPED"] }, ...(riderId ? { riderId } : {}) },
    orderBy: [{ riderId: "asc" }, { slotStartMin: "asc" }, { shipPincode: "asc" }],
    include: { items: { select: { qty: true } } },
  });
  const people = await db.user.findMany({ where: { id: { in: [...new Set(orders.map((o) => o.riderId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, phone: true } });
  const nameOf = (id: string | null) => { const p = people.find((u) => u.id === id); return p ? `${p.name || p.phone}` : "Not assigned"; };
  const groups = new Map<string, typeof orders>();
  for (const o of orders) groups.set(o.riderId ?? "", [...(groups.get(o.riderId ?? "") ?? []), o]);

  return (
    <div className="mx-auto max-w-4xl p-4 text-sm sm:p-8 print:max-w-none print:p-0">
      <style>{`@page { size: A4; margin: 10mm; }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/local-deliveries?date=${date}`} className="text-sm text-ink-soft hover:underline">← Local deliveries</Link>
        <span className="text-ink-soft">{orders.length} stop{orders.length === 1 ? "" : "s"}</span>
        {orders.length > 0 && <PrintButton />}
      </div>
      {orders.length === 0 && <p className="card p-6 text-center text-ink-soft">No local deliveries to run for {dayLabel(date)}.</p>}
      {[...groups.entries()].map(([rid, list], gi) => {
        const cod = list.reduce((s, o) => s + codToCollect(o), 0);
        return (
          <article key={rid || "none"} className={gi < groups.size - 1 ? "mb-10 print:break-after-page" : ""}>
            <header className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b-2 border-ink pb-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Run sheet · {FROM_ADDRESS.brand}</p>
                <h1 className="text-xl font-bold">{dayLabel(date)} · {nameOf(rid || null)}</h1>
              </div>
              <p className="tnum text-right">{list.length} stop{list.length === 1 ? "" : "s"}<br /><b>COD to collect {rupees(cod, { decimals: true })}</b></p>
            </header>
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-ink text-left text-xs uppercase">
                  <th className="py-1 pr-2">#</th><th className="pr-2">Slot</th><th className="pr-2">Order / customer</th><th className="pr-2">Address</th><th className="pr-2 text-right">Items</th><th className="pr-2 text-right">Collect</th><th className="w-28">Signature / note</th>
                </tr>
              </thead>
              <tbody>
                {list.map((o, i) => {
                  const due = codToCollect(o);
                  return (
                    <tr key={o.id} className="break-inside-avoid border-b border-line align-top">
                      <td className="py-2 pr-2">{i + 1}</td>
                      <td className="whitespace-nowrap pr-2">{o.slotStartMin != null && o.slotEndMin != null ? timeRange(o.slotStartMin, o.slotEndMin) : "—"}</td>
                      <td className="pr-2"><b>{o.number}</b><br />{o.shipName}<br /><span className="tnum">{o.shipPhone}</span></td>
                      <td className="pr-2">{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}, {o.shipCity} {o.shipPincode}</td>
                      <td className="tnum pr-2 text-right">{o.items.reduce((n, it) => n + it.qty, 0)}</td>
                      <td className="tnum pr-2 text-right">{due > 0 ? <b>{rupees(due, { decimals: true })}</b> : "Prepaid"}</td>
                      <td />
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-ink-soft">Ask each customer for the 4-digit code from WhatsApp and enter it on the rider screen. Cash collected is handed to the office at the end of the day.</p>
          </article>
        );
      })}
    </div>
  );
}
