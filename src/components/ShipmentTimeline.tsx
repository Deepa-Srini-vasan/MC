import { SHIPMENT_CODE_LABEL, type ShipmentCode } from "@/lib/shipping/courier/types";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { rich } from "@/app/(store)/account/rich";
import { trackingNeedsAwb } from "@/lib/shipping/courier/manualCouriers";

type Scan = { id: string; code: string | null; status: string; location: string | null; note: string | null; at: Date };

/** Customer-facing courier details and scan timeline (newest first). */
export async function ShipmentTimeline({ courier, awb, trackingUrl, events }: { courier: string | null; awb: string | null; trackingUrl: string | null; events: Scan[] }) {
  if (!awb) return null;
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const scans = [...events].sort((a, b) => +b.at - +a.at);
  return (
    <div className="grid gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="min-w-0 break-words">{rich(t("order.shipment.shippedWith"), { courier: <b>{courier ?? t("order.shipment.ourCourier")}</b>, awb: <span className="font-mono">{awb}</span> })}</p>
        {trackingUrl && (
          <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="btn-ghost px-3 py-1.5 text-sm">
            {t("order.shipment.trackOnSite")}<span className="sr-only"> {t("order.shipment.newTab")}</span>
          </a>
        )}
      </div>
      {trackingNeedsAwb(trackingUrl) && <p className="text-xs text-ink-soft">{rich(t("order.shipment.enterAwb"), { awb: <span className="font-mono">{awb}</span> })}</p>}
      {scans.length > 0 && (
        <ol className="grid gap-0" aria-label={t("order.shipment.updatesAria")}>
          {scans.map((e, i) => {
            const label = e.code ? t.dyn(`order.shipment.${e.code}`, undefined, SHIPMENT_CODE_LABEL[e.code as ShipmentCode] ?? e.status) : e.status;
            const bad = e.code === "NDR" || e.code === "RTO_INITIATED" || e.code === "RTO_DELIVERED";
            return (
              <li key={e.id} className="relative grid grid-cols-[16px_1fr] gap-3 pb-4 last:pb-0">
                {i < scans.length - 1 && <span aria-hidden className="absolute left-[7px] top-4 h-full w-0.5 bg-line" />}
                <span aria-hidden className={`relative mt-1 h-4 w-4 rounded-full border-2 ${i === 0 ? (bad ? "border-red-600 bg-red-600" : "border-leaf-600 bg-leaf-600") : "border-line bg-white"}`} />
                <div className="text-sm">
                  <p className={i === 0 ? "font-semibold" : ""}>
                    <span className={bad ? "text-red-700" : ""}>{label}</span>
                    {e.location && <span className="text-ink-soft"> · {e.location}</span>}
                  </p>
                  {e.code === "NDR" && (e.note || i === 0) && (
                    <p className="text-xs text-ink-soft">
                      {e.note}{e.note && i === 0 ? ". " : ""}{i === 0 && t("order.shipment.ndrHelp")}
                    </p>
                  )}
                  <p className="tnum text-xs text-ink-faint">{formatDate(e.at, locale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
