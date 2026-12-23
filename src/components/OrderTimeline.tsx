import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { customerNote } from "@/lib/orders/customerNotes";

const HAPPY_PATH = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"];

export async function OrderTimeline({ status, events }: { status: string; events: { status: string; createdAt: Date; note: string | null }[] }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const label = (s: string) => t.dyn(`order.status.${s}`, undefined, ORDER_STATUS_LABEL[s] ?? s);
  if (!HAPPY_PATH.includes(status)) {
    const note = customerNote(events.at(-1)?.note);
    return (
      <div className="rounded-lg bg-grain-50 px-4 py-3 text-sm">
        <b>{label(status)}</b>
        {note && <span className="text-ink-soft"> · {note}</span>}
      </div>
    );
  }
  const reached = HAPPY_PATH.indexOf(status);
  return (
    <ol className="grid grid-cols-4 gap-2">
      {HAPPY_PATH.map((s, i) => {
        const at = events.find((e) => e.status === s)?.createdAt;
        const done = i <= reached;
        return (
          <li key={s} className="grid min-w-0 content-start gap-2">
            <span className={`h-1.5 rounded-full ${done ? "bg-leaf-600" : "bg-line"}`} />
            <span className={`break-words text-xs font-semibold leading-tight sm:text-sm ${done ? "text-leaf-800" : "text-ink-faint"}`}>{label(s)}</span>
            {at && <span className="text-[11px] text-ink-faint">{formatDate(at, locale, { day: "numeric", month: "short" })}</span>}
          </li>
        );
      })}
    </ol>
  );
}
