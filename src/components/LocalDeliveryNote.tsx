import { getT, getLocale } from "@/i18n/server";
import { HTML_LANG } from "@/i18n/config";
import { slotLabel } from "@/lib/shipping/localSlots";

type O = {
  deliveryMode: string; status: string; slotDate: string | null; slotStartMin: number | null; slotEndMin: number | null;
  deliveryOtp?: string | null; needsReschedule: boolean;
};

/**
 * Customer-facing local delivery box (order page and track page): "Arriving Thu 5 Dec, 4–7 pm"
 * and, on the logged-in order page only (showCode), the 4-digit delivery code while it's out for delivery.
 */
export async function LocalDeliveryNote({ order, showCode }: { order: O; showCode: boolean }) {
  if (order.deliveryMode !== "LOCAL" || !order.slotDate || order.slotStartMin == null || order.slotEndMin == null) return null;
  if (["CANCELLED", "REFUNDED", "RTO"].includes(order.status)) return null;
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const slot = slotLabel(order.slotDate, order.slotStartMin, order.slotEndMin, HTML_LANG[locale]);
  const delivered = ["DELIVERED", "RETURN_REQUESTED"].includes(order.status);
  return (
    <div className="grid gap-2 border-t border-line pt-4 text-sm">
      <p><span aria-hidden>🛵 </span><b>{t("order.local.ownTeam")}</b>{!delivered && <> · {t("order.local.arriving", { slot })}</>}</p>
      {order.needsReschedule && !delivered && <p className="rounded-lg bg-grain-50 px-3 py-2 text-grain-700">{t("order.local.missed")}</p>}
      {showCode && order.status === "SHIPPED" && order.deliveryOtp && (
        <div className="grid gap-1 rounded-2xl border-2 border-leaf-500 bg-leaf-50 p-4" role="status">
          <p className="text-xs font-semibold uppercase tracking-wide text-leaf-800">{t("order.local.codeTitle")}</p>
          <p className="tnum text-4xl font-bold tracking-[0.3em] text-leaf-800">{order.deliveryOtp}</p>
          <p>{t("order.local.codeText", { code: order.deliveryOtp })}</p>
          <p className="text-xs text-ink-soft">{t("order.local.codeHelp")}</p>
        </div>
      )}
    </div>
  );
}
