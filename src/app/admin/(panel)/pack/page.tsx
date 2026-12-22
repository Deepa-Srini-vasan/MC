import Link from "next/link";
import { db } from "@/lib/core/db";
import { pageGuard } from "../guard";
import { canWorkOrders, NO_ORDER_WORK } from "@/lib/orders/refundLimits";
import { PackStation } from "./PackStation";
import { PRIORITY_ORDER } from "@/lib/orders/orderTags";
import { TagPills, PriorityMark } from "../orders/TagPills";

export const metadata = { title: "Pack orders" };

export default async function PackPage() {
  const me = await pageGuard("orders");
  const waiting = await db.order.findMany({
    where: { status: "CONFIRMED" },
    orderBy: PRIORITY_ORDER,
    take: 30,
    select: {
      id: true, number: true, shipName: true, createdAt: true, addressChangedAt: true, priority: true, _count: { select: { items: true } },
      tags: { orderBy: { createdAt: "asc" }, select: { tag: { select: { id: true, name: true, color: true } } } },
    },
  });
  return (
    <div className="grid max-w-4xl gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Pack orders</h1>
          <p className="text-sm text-ink-soft">Scan the packing slip, then scan every product. The order is marked packed only when the items match.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/print/barcodes" className="btn-ghost">Print product barcodes</Link>
          {waiting.length > 0 && <Link href={`/admin/print/packing-slip?ids=${waiting.map((o) => o.id).join(",")}`} target="_blank" className="btn-ghost">Print all {waiting.length} slips</Link>}
        </div>
      </div>
      {canWorkOrders(me.role) ? <PackStation /> : <p className="card p-5 text-sm text-ink-soft">{NO_ORDER_WORK}</p>}
      <section className="card overflow-hidden">
        <h2 className="border-b border-line px-5 py-3 font-bold">Waiting to be packed <span className="font-normal text-ink-faint">({waiting.length}, priority first, then oldest)</span></h2>
        {waiting.length === 0 ? <p className="p-5 text-sm text-ink-soft">Nothing to pack right now.</p> : (
          <ul className="divide-y divide-line text-sm">
            {waiting.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <span className="flex flex-wrap items-center gap-1">
                  <PriorityMark priority={o.priority} />
                  <Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link> · {o.shipName}
                  {o.addressChangedAt && <span className="pill ml-1 bg-grain-100 text-grain-700">Address changed by customer</span>}
                  <TagPills tags={o.tags.map((t) => t.tag)} />
                </span>
                <span className="text-xs text-ink-faint">{o._count.items} line{o._count.items === 1 ? "" : "s"} · {o.createdAt.toLocaleDateString("en-IN")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
