import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { RESOLUTION_LABEL, RETURN_REASON_LABEL, RETURN_STATUS_LABEL, RETURN_TYPE_LABEL, pointsFor } from "@/lib/orders/returns";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

type Req = {
  id: string;
  number: string;
  type: string;
  reason: string;
  status: string;
  resolution: string | null;
  refundPaise: number;
  pickupNeeded: boolean;
  pickupAwb: string | null;
  pickupCourier: string | null;
  staffNote: string | null;
  createdAt: Date;
  replacementOrder?: { number: string } | null;
  items: { qty: number; name: string }[];
};

function steps(r: Req) {
  const s = ["REQUESTED", "APPROVED"];
  if (r.pickupNeeded) s.push("PICKUP_SCHEDULED", "PICKED_UP", "RECEIVED");
  s.push(r.type === "RETURN" ? "REFUNDED" : "REPLACED");
  return s;
}

const STOPPED = ["REJECTED", "CANCELLED", "CLOSED"];

/** The customer's return requests for one order, each with a simple progress line. */
export async function ReturnList({ requests }: { requests: Req[] }) {
  if (requests.length === 0) return null;
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const status = (s: string) => t.dyn(`order.returnStatus.${s}`, undefined, RETURN_STATUS_LABEL[s] ?? s);
  return (
    <section id="returns" className="card grid gap-4 p-5" aria-labelledby="returns-h">
      <h3 id="returns-h" className="font-bold">{t("order.returns.title")}</h3>
      {requests.map((r) => {
        const path = steps(r);
        const reached = path.indexOf(r.status);
        const done = r.status === "CLOSED" ? path.length - 1 : reached;
        return (
          <article key={r.id} className="grid gap-3 rounded-xl border border-line p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <b>{r.number}</b> <span className="text-ink-soft">· {t.dyn(`order.returnType.${r.type}`, undefined, RETURN_TYPE_LABEL[r.type] ?? r.type)} · {t.dyn(`order.returnReason.${r.reason}`, undefined, RETURN_REASON_LABEL[r.reason] ?? r.reason)}</span>
                <p className="text-xs text-ink-faint">{t("order.returns.raised", { date: formatDate(r.createdAt, locale) })} · {r.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}</p>
              </div>
              <span className={`pill ${STOPPED.includes(r.status) && r.status !== "CLOSED" ? "bg-grain-100 text-grain-700" : "bg-leaf-100 text-leaf-800"}`}>{status(r.status)}</span>
            </div>
            {!STOPPED.includes(r.status) || r.status === "CLOSED" ? (
              <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${path.length}, minmax(0, 1fr))` }} aria-label={t("order.returns.progressAria", { number: r.number })}>
                {path.map((s, i) => (
                  <li key={s} className="grid min-w-0 content-start gap-1" aria-current={i === done ? "step" : undefined}>
                    <span className={`h-1.5 rounded-full ${i <= done ? "bg-leaf-600" : "bg-line"}`} />
                    <span className={`break-words text-[11px] font-semibold leading-tight sm:text-xs ${i <= done ? "text-leaf-800" : "text-ink-faint"}`}>{status(s)}</span>
                  </li>
                ))}
              </ol>
            ) : null}
            {r.status === "REJECTED" && r.staffNote && <p className="rounded-lg bg-grain-50 px-3 py-2">{t("order.returns.reason", { note: r.staffNote })}</p>}
            {r.pickupAwb && ["PICKUP_SCHEDULED", "PICKED_UP"].includes(r.status) && <p className="text-ink-soft">{t("order.returns.pickupBy", { courier: r.pickupCourier ?? t("order.returns.courier") })} <span className="font-mono">{r.pickupAwb}</span></p>}
            {r.status === "APPROVED" && !r.pickupNeeded && <p className="text-ink-soft">{t("order.returns.noSendBack")}</p>}
            {r.type === "RETURN" && r.refundPaise > 0 && (
              <p className="text-ink-soft">
                {r.status === "REFUNDED" || r.status === "CLOSED" ? t("order.returns.refunded") : t("order.returns.expected")} <b className="tnum text-ink">{r.resolution === "POINTS" ? t("order.returns.points", { count: pointsFor(r.refundPaise) }) : rupees(r.refundPaise, { decimals: true })}</b>
                {r.resolution ? ` · ${t.dyn(`order.resolution.${r.resolution}`, undefined, RESOLUTION_LABEL[r.resolution] ?? r.resolution)}` : ""}
              </p>
            )}
            {r.replacementOrder && <p>{t("order.returns.replacementOrder")} <Link href={`/order/${r.replacementOrder.number}`} className="font-semibold text-leaf-700 underline">{r.replacementOrder.number}</Link></p>}
            {r.status === "REQUESTED" && (
              <form action="/api/returns/cancel" method="post">
                <input type="hidden" name="id" value={r.id} />
                <button className="btn-ghost px-4 py-1.5 text-sm text-red-700">{t("order.returns.cancelRequest")}</button>
              </form>
            )}
          </article>
        );
      })}
    </section>
  );
}
