import Link from "next/link";
import { db } from "@/lib/core/db";
import { ActionForm } from "../ActionForm";
import { refreshTracking, cancelShipment } from "../../../shipmentActions";
import { NdrActions, NDR_STATUS_LABEL, ScanList, dt } from "../../shipments/parts";
import { PROVIDER_LABEL } from "@/lib/shipping/courier/types";

/** Courier details, scan timeline and NDR / cancel actions for one order. Self-contained: loads its own data. */
export async function ShipmentCard({ orderId }: { orderId: string }) {
  const o = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true, status: true, courier: true, awb: true, shipProvider: true, shipmentId: true, trackingUrl: true, shippedAt: true, deliveredAt: true,
      lastTrackedAt: true, ndrStatus: true, ndrReason: true, ndrAttempts: true, ndrAt: true, rtoReason: true, shipPhone: true,
      shipmentEvents: { orderBy: { at: "desc" }, take: 50 },
    },
  });
  if (!o || (!o.awb && o.shipmentEvents.length === 0)) return null;
  const tracked = !!o.shipProvider;
  const pickedUp = o.shipmentEvents.some((e) => e.code !== null);
  const ndrOpen = o.status === "SHIPPED" && (o.ndrStatus === "OPEN" || o.ndrStatus === "REATTEMPT");

  return (
    <section className="card grid gap-4 p-5" aria-labelledby="shipment-h">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="shipment-h" className="font-bold">Shipment</h2>
        <Link href="/admin/shipments" className="text-xs text-leaf-700 underline">Shipments & NDR</Link>
      </div>
      <dl className="tnum grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-ink-soft">Courier</dt>
        <dd>{o.courier ?? "—"} <span className="text-xs text-ink-faint">({tracked ? PROVIDER_LABEL[o.shipProvider!] ?? o.shipProvider : "entered by hand"})</span></dd>
        <dt className="text-ink-soft">AWB</dt>
        <dd className="font-mono">{o.awb ?? "—"}</dd>
        {o.shipmentId && (<><dt className="text-ink-soft">Shipment id</dt><dd className="font-mono text-xs">{o.shipmentId}</dd></>)}
        {o.trackingUrl && (<><dt className="text-ink-soft">Tracking</dt><dd><a href={o.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-leaf-700 underline">Open courier tracking page</a></dd></>)}
        {o.shippedAt && (<><dt className="text-ink-soft">Booked</dt><dd>{dt(o.shippedAt)}</dd></>)}
        {o.deliveredAt && (<><dt className="text-ink-soft">Delivered</dt><dd>{dt(o.deliveredAt)}</dd></>)}
        {o.ndrStatus && (<><dt className="text-ink-soft">Failed delivery</dt><dd>{NDR_STATUS_LABEL[o.ndrStatus] ?? o.ndrStatus} · {o.ndrAttempts} attempt{o.ndrAttempts === 1 ? "" : "s"}{o.ndrReason ? ` · ${o.ndrReason}` : ""}</dd></>)}
        {o.rtoReason && (<><dt className="text-ink-soft">Return reason</dt><dd>{o.rtoReason}</dd></>)}
      </dl>

      {ndrOpen && tracked && (
        <div className="grid gap-2 rounded-lg border border-grain-300 bg-grain-50 p-3">
          <p className="text-sm font-semibold text-grain-700">
            {o.ndrStatus === "OPEN" ? "The courier is waiting for an instruction." : "Re-attempt requested. You can still change it to a return."}
          </p>
          <NdrActions orderId={o.id} attempts={o.ndrAttempts} phone={o.shipPhone} reason={o.ndrReason} idPrefix="sc" />
        </div>
      )}

      <div className="grid gap-2">
        <h3 className="text-sm font-bold">Courier updates</h3>
        <ScanList events={o.shipmentEvents} />
      </div>

      {tracked && ["SHIPPED", "RTO"].includes(o.status) && (
        <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
          <ActionForm action={refreshTracking} submitLabel="Refresh tracking" pendingLabel="Checking…" buttonClass="btn-ghost w-full">
            <input type="hidden" name="id" value={o.id} />
            {o.lastTrackedAt && <span className="text-xs text-ink-faint">Last checked {dt(o.lastTrackedAt)}</span>}
          </ActionForm>
          {o.status === "SHIPPED" && !pickedUp && (
            <ActionForm action={cancelShipment} submitLabel="Cancel shipment" pendingLabel="Cancelling…" buttonClass="btn-ghost w-full text-red-700">
              <input type="hidden" name="id" value={o.id} />
              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" name="confirm" className="mt-0.5" />
                Cancel with the courier and move the order back to Packed (only before pickup)
              </label>
            </ActionForm>
          )}
        </div>
      )}
      {!tracked && o.status === "SHIPPED" && (
        <p className="text-xs text-ink-faint">This AWB was entered by hand, so tracking isn’t automatic. Mark the order delivered or returned from Update status.</p>
      )}
    </section>
  );
}
