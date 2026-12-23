import { OrderTimeline } from "@/components/OrderTimeline";
import { LiveRefresh } from "@/components/LiveRefresh";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { liveTracking, refreshEvery } from "@/lib/orders/liveTracking";

type Props = {
  order: Parameters<typeof liveTracking>[0] & { events: { status: string; createdAt: Date; note: string | null }[] };
  /** "Expected by" date of a courier order, when it is still ahead. */
  eta: Date | null;
};

/** The live progress panel on the order page and the Track page. Checks for news by itself until the order is finished. */
export async function LiveTracking({ order, eta }: Props) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const live = liveTracking(order);
  const every = refreshEvery(order.status, live?.headline ?? null);
  const bad = live?.headline === "PROBLEM" || live?.headline === "RETURNING";
  const time = (d: Date) => formatDate(d, locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <div className="grid gap-4">
      {live ? (
        <>
          <div className={`grid gap-1 rounded-2xl px-4 py-3.5 ${bad ? "bg-grain-50 text-grain-700" : "bg-leaf-50 text-leaf-800"}`}>
            <p className="text-lg font-bold leading-snug" role="status">{t(`order.live.${live.headline}`)}</p>
            {eta && ["CONFIRMED", "PACKED", "SHIPPED"].includes(live.headline) && <p className="text-sm font-semibold">{t("order.page.expectedBy", { date: formatDate(eta, locale) })}</p>}
          </div>
          <ol className="grid" aria-label={t("order.live.steps")}>
            {live.steps.map((s, i) => (
              <li key={s.step} aria-current={s.state === "now" ? "step" : undefined} className="relative grid grid-cols-[28px_1fr] gap-3 pb-5 last:pb-0">
                {i < live.steps.length - 1 && (
                  <span aria-hidden className={`absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 ${s.state === "done" ? "bg-leaf-600" : "bg-line"}`} />
                )}
                <span aria-hidden className={`grid h-7 w-7 place-items-center rounded-full border-2 text-xs font-bold ${
                  s.state === "done" ? "border-leaf-600 bg-leaf-600 text-white"
                    : s.state === "now" ? "border-leaf-600 bg-white text-leaf-800 ring-4 ring-leaf-100 motion-safe:animate-pulse"
                      : "border-line bg-white text-ink-faint"}`}>{s.state === "done" ? "✓" : i + 1}</span>
                <div className="min-w-0 pt-1">
                  <p className={`break-words text-sm font-semibold leading-tight ${s.state === "todo" ? "text-ink-faint" : "text-ink"}`}>
                    {s.step === "OUT_FOR_DELIVERY" ? t("order.shipment.OUT_FOR_DELIVERY") : t(`order.status.${s.step}`)}
                    {s.state === "done" && <span className="sr-only"> ({t("order.live.done")})</span>}
                  </p>
                  {s.at && <p className="tnum text-xs text-ink-soft">{time(s.at)}</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <OrderTimeline status={order.status} events={order.events} />
      )}
      {every && (
        <LiveRefresh
          everyMs={every}
          checked={t("order.live.checked", { time: formatDate(new Date(), locale, { hour: "numeric", minute: "2-digit" }) })}
          paused={t("order.live.paused")}
          again={t("order.live.again")}
        />
      )}
    </div>
  );
}
