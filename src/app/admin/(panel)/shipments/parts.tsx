import { ActionForm } from "../orders/ActionForm";
import { ndrReattempt, ndrReturn } from "../../shipmentActions";
import { SHIPMENT_CODE_LABEL, type ShipmentCode } from "@/lib/shipping/courier/types";

export const NDR_STATUS_LABEL: Record<string, string> = {
  OPEN: "Action needed",
  REATTEMPT: "Re-attempt requested",
  RTO_REQUESTED: "Return requested",
  RESOLVED: "Resolved",
};

export const codeLabel = (code: string | null, status: string) => (code ? SHIPMENT_CODE_LABEL[code as ShipmentCode] ?? status : status);

export const dt = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** IST date "YYYY-MM-DD", `addDays` from today. */
const istDate = (addDays = 0) => new Date(Date.now() + 5.5 * 3600_000 + addDays * 86400_000).toISOString().slice(0, 10);

/** Re-attempt / return-to-origin instructions for a failed delivery. */
export function NdrActions({ orderId, attempts, phone, reason, idPrefix }: { orderId: string; attempts: number; phone: string; reason: string | null; idPrefix: string }) {
  const suggestRto = attempts >= 3;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {suggestRto && (
        <p className="rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700 sm:col-span-2">
          {attempts} delivery attempts have failed. Returning the parcel to origin is suggested.
        </p>
      )}
      <ActionForm action={ndrReattempt} submitLabel="Re-attempt delivery" pendingLabel="Sending…" className="grid content-start gap-2 rounded-lg border border-line p-3" buttonClass={suggestRto ? "btn-ghost" : "btn-primary"}>
        <input type="hidden" name="id" value={orderId} />
        <div>
          <label htmlFor={`${idPrefix}-date`} className="label">Deliver on</label>
          <input id={`${idPrefix}-date`} name="date" type="date" min={istDate(0)} max={istDate(7)} defaultValue={istDate(1)} className="input" />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-phone`} className="label">New phone (optional)</label>
          <input id={`${idPrefix}-phone`} name="phone" className="input tnum" inputMode="tel" placeholder={phone} />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-addr`} className="label">Address note (optional)</label>
          <input id={`${idPrefix}-addr`} name="address" className="input" maxLength={200} placeholder="Landmark, corrected door no., etc." />
        </div>
      </ActionForm>
      <ActionForm action={ndrReturn} submitLabel="Return to origin" pendingLabel="Sending…" className="grid content-start gap-2 rounded-lg border border-line p-3" buttonClass={suggestRto ? "btn-primary" : "btn-ghost text-red-700"}>
        <input type="hidden" name="id" value={orderId} />
        <div>
          <label htmlFor={`${idPrefix}-reason`} className="label">Reason</label>
          <input id={`${idPrefix}-reason`} name="reason" className="input" maxLength={200} defaultValue={reason ?? ""} placeholder="e.g. Customer refused" />
        </div>
        <p className="text-xs text-ink-faint">The courier sends the parcel back to the warehouse. Stock is released when you mark it received back.</p>
      </ActionForm>
    </div>
  );
}

/** Courier scans, newest first. */
export function ScanList({ events }: { events: { id: string; code: string | null; status: string; location: string | null; note: string | null; at: Date }[] }) {
  if (!events.length) return <p className="text-sm text-ink-soft">No courier scans yet.</p>;
  return (
    <ol className="grid gap-2 text-sm">
      {events.map((e) => (
        <li key={e.id} className="flex gap-3">
          <span className="tnum w-28 shrink-0 text-xs text-ink-faint">{dt(e.at)}</span>
          <span>
            <b className={e.code === "NDR" || e.code?.startsWith("RTO") ? "text-red-700" : ""}>{codeLabel(e.code, e.status)}</b>
            {e.code && e.status !== codeLabel(e.code, e.status) ? <span className="text-ink-soft"> · {e.status}</span> : null}
            {e.location ? <span className="text-ink-soft"> · {e.location}</span> : null}
            {e.note ? <span className="block text-xs text-ink-faint">{e.note}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
