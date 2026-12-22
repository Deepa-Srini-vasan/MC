import { scheduleState } from "@/lib/catalog/catalog";
import { istShort } from "@/lib/core/ist";

/** Live / Hidden / Scheduled pills for a product, with go-live and end times in IST. */
export function ScheduleBadges({ p, now = new Date() }: { p: { isActive: boolean; publishAt: Date | null; unpublishAt: Date | null }; now?: Date }) {
  const state = scheduleState(p, now);
  return (
    <>
      {state === "live" && <span className="pill bg-leaf-100 text-leaf-800">Live</span>}
      {state === "hidden" && <span className="pill bg-line text-ink-soft">Hidden</span>}
      {state === "scheduled" && <span className="pill bg-[#ebe4fd] text-[#6e56cc]">Scheduled · goes live {istShort(p.publishAt!)}</span>}
      {state === "ended" && <span className="pill bg-line text-ink-soft">Ended {istShort(p.unpublishAt!)}</span>}
      {state !== "ended" && p.unpublishAt && p.unpublishAt > now && <span className="pill bg-grain-50 text-grain-700">Ends {istShort(p.unpublishAt)}</span>}
    </>
  );
}
