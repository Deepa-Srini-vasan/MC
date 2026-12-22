import Link from "next/link";
import { redirect } from "next/navigation";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../guard";
import { LdForm } from "../LdForm";
import { cashHandoverAction } from "../../../localDeliveryActions";
import { riderCashSummary } from "@/lib/shipping/localDelivery";
import { dayLabel } from "@/lib/shipping/localSlots";

export const metadata = { title: "Rider cash" };

/** COD money riders collected per day (cash and UPI apart), and handing it over to the office. */
export default async function RiderCash() {
  const me = await pageGuard("delivery");
  if (!ROLE_ACCESS[me.role]?.includes("orders")) redirect("/admin/local-deliveries/rider");
  const rows = await riderCashSummary(14);
  const pendingCash = rows.reduce((s, r) => s + r.pendingCashPaise, 0);
  return (
    <div className="grid gap-6">
      <div>
        <Link href="/admin/local-deliveries" className="text-sm text-ink-soft hover:underline">← Local deliveries</Link>
        <h1 className="page-title">Rider cash</h1>
        <p className="text-sm text-ink-soft">Cash-on-delivery money collected by our own riders in the last 14 days. Count the cash, check UPI against the bank app, then mark the day handed over.</p>
      </div>
      {pendingCash > 0 && <p className="card tnum p-4 text-sm">Cash still with riders: <b>{rupees(pendingCash, { decimals: true })}</b></p>}
      {rows.length === 0 ? <p className="card p-6 text-center text-sm text-ink-soft">No COD collected by riders in the last 14 days.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-4 py-3">Day</th><th>Rider</th><th className="text-right">Orders</th><th className="text-right">Cash</th><th className="text-right">UPI</th><th className="px-4">Handed over</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const pending = r.pendingCashPaise + r.pendingUpiPaise;
                return (
                  <tr key={`${r.riderId}-${r.day}`} className="align-top">
                    <td className="px-4 py-3">{dayLabel(r.day)}</td>
                    <td className="py-3">{r.rider}</td>
                    <td className="tnum py-3 text-right">{r.orders}</td>
                    <td className="tnum py-3 text-right">{rupees(r.cashPaise, { decimals: true })}</td>
                    <td className="tnum py-3 text-right">{rupees(r.upiPaise, { decimals: true })}</td>
                    <td className="px-4 py-2">
                      {pending > 0 ? (
                        <LdForm action={cashHandoverAction} submitLabel={`Mark ${rupees(pending, { decimals: true })} handed over`} pendingLabel="Saving…" buttonClass="btn-ghost px-3 py-1.5 text-sm" className="grid gap-1">
                          <input type="hidden" name="riderId" value={r.riderId} />
                          <input type="hidden" name="day" value={r.day} />
                          {r.handedOverAt && <span className="text-xs text-ink-faint">Part handed over earlier</span>}
                        </LdForm>
                      ) : (
                        <span className="text-xs text-leaf-700">✓ {r.handedOverAt?.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Kolkata" })} · {r.handedOverBy}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
