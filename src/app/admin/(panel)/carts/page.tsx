import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";

export const metadata = { title: "Abandoned carts" };

export default async function Carts() {
  await pageGuard("customers");
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [open, recovered, reminded] = await Promise.all([
    db.cartSnapshot.findMany({ where: { valuePaise: { gt: 0 } }, orderBy: { changedAt: "desc" }, take: 200, include: { user: true } }),
    db.cartSnapshot.findMany({ where: { recoveredAt: { gte: monthStart } }, select: { recoveredOrderId: true } }),
    db.cartSnapshot.count({ where: { reminder1At: { gte: monthStart } } }),
  ]);
  const recoveredOrders = await db.order.findMany({ where: { id: { in: recovered.map((r) => r.recoveredOrderId!).filter(Boolean) } }, select: { totalPaise: true } });
  const recoveredValue = recoveredOrders.reduce((t, o) => t + o.totalPaise, 0);
  const rate = reminded ? Math.round((recovered.length / reminded) * 100) : 0;
  return (
    <div className="grid gap-5">
      <h1 className="page-title">Abandoned carts</h1>
      <p className="max-w-2xl text-sm text-ink-soft">Carts of logged-in customers who didn’t check out. The hourly job sends a WhatsApp reminder after 1 hour and another after 24 hours (change these in Settings). Customers who opted out are never messaged.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        {[["Open carts", String(open.length)], ["Reminded this month", String(reminded)], ["Recovered this month", `${recovered.length} (${rate}%)`], ["Recovered revenue", rupees(recoveredValue)]].map(([l, v]) => (
          <div key={l} className="card grid gap-1 p-4"><span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{l}</span><span className="tnum text-2xl font-bold">{v}</span></div>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="px-4 py-3">Customer</th><th className="text-right">Items</th><th className="text-right">Value</th><th>Last changed</th><th>Reminders</th><th className="px-4">Status</th></tr></thead>
          <tbody className="divide-y divide-line">
            {open.map((c) => {
              const items = (JSON.parse(c.lines) as { qty: number }[]).reduce((t, l) => t + l.qty, 0);
              return (
                <tr key={c.id}>
                  <td className="px-4 py-3">{c.user.name ?? "—"}<span className="block text-xs text-ink-faint">{c.user.phone}</span></td>
                  <td className="tnum text-right">{items}</td>
                  <td className="tnum text-right">{rupees(c.valuePaise)}</td>
                  <td>{c.changedAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="text-xs">{c.reminder2At ? "2 sent" : c.reminder1At ? "1 sent" : "none yet"}</td>
                  <td className="px-4">{c.user.marketingOptOut ? <span className="pill bg-line text-ink-soft">Opted out</span> : <span className="pill bg-grain-100 text-grain-700">Open</span>}</td>
                </tr>
              );
            })}
            {open.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">No abandoned carts right now.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
