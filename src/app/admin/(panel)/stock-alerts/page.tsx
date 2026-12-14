import Link from "next/link";
import { db } from "@/lib/db";
import { pageGuard } from "../guard";
import { InvForm } from "../inventory/InvForm";
import { sendBackInStockNow } from "./actions";
import { maskPhone, stockAlertDemand } from "./data";

export const metadata = { title: "Back-in-stock requests" };
export const dynamic = "force-dynamic";

const date = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const dateTime = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const daysAgo = (d: Date) => {
  const n = Math.floor((Date.now() - +d) / 86400000);
  return n <= 0 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`;
};

export default async function StockAlertsPage() {
  await pageGuard("inventory");
  const since30 = new Date(Date.now() - 30 * 86400000);
  const [demand, recent, notified30, people] = await Promise.all([
    stockAlertDemand(),
    db.stockAlert.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { variant: { select: { label: true, product: { select: { name: true } } } } },
    }),
    db.stockAlert.count({ where: { notifiedAt: { gte: since30 } } }),
    db.stockAlert.findMany({ where: { notifiedAt: null }, select: { phone: true }, distinct: ["phone"] }),
  ]);
  const waiting = demand.reduce((s, r) => s + r.waiting, 0);
  const ready = demand.filter((r) => r.stock > 0 && r.isActive).reduce((s, r) => s + r.waiting, 0);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold">Back-in-stock requests</h1>
          <p className="text-sm text-ink-soft">Shoppers who asked for a WhatsApp when an out-of-stock pack returns. Use this to decide what to make or restock first.</p>
        </div>
        <nav aria-label="Back-in-stock tools" className="flex flex-wrap gap-2">
          <Link href="/admin/inventory" className="btn-ghost">Inventory</Link>
          <a href="/admin/stock-alerts/export" className="btn-ghost" download>Export CSV</a>
        </nav>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Summary">
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Requests waiting</p><p className="tnum mt-1 text-xl font-bold">{waiting}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Shoppers waiting</p><p className="tnum mt-1 text-xl font-bold">{people.length}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Packs requested</p><p className="tnum mt-1 text-xl font-bold">{demand.length}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Alerts sent (30 days)</p><p className="tnum mt-1 text-xl font-bold">{notified30}</p></div>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-5" aria-labelledby="send-h">
        <div className="grid gap-0.5">
          <h2 id="send-h" className="font-bold">Send alerts</h2>
          <p className="text-sm text-ink-soft">
            {ready
              ? <><span className="tnum font-semibold text-ink">{ready}</span> request{ready === 1 ? " is" : "s are"} for packs back in stock now.</>
              : "No requested pack is back in stock yet."}
            {" "}Alerts go out automatically when stock is received, and from the hourly stock job (up to 50 shoppers per run, one message each).
          </p>
        </div>
        <InvForm action={sendBackInStockNow} submitLabel="Send now" pendingLabel="Sending…" buttonClass="btn-primary" className="flex flex-wrap items-center gap-2" />
      </section>

      <section className="card overflow-x-auto" aria-labelledby="demand-h">
        <h2 id="demand-h" className="px-5 pt-5 font-bold">Demand by pack</h2>
        <table className="mt-3 w-full min-w-[640px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-5 py-2">Product · pack</th><th className="text-right">Waiting</th><th className="pl-4">Oldest request</th><th className="px-5 text-right">Sellable stock</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {demand.map((r) => (
              <tr key={r.variantId} className="hover:bg-leaf-50">
                <td className="px-5 py-2.5">
                  <Link href={`/p/${r.slug}`} className="font-semibold text-leaf-700 hover:underline">{r.productName}</Link>
                  <span className="text-ink-soft"> · {r.label}</span>
                  <span className="block font-mono text-xs text-ink-faint">{r.sku}</span>
                  {!r.isActive && <span className="pill mt-1 bg-line text-ink-soft">Off sale: alerts won&apos;t send</span>}
                </td>
                <td className="tnum text-right text-base font-bold">{r.waiting}</td>
                <td className="pl-4">{date(r.oldest)} <span className="block text-xs text-ink-faint">{daysAgo(r.oldest)}</span></td>
                <td className={`tnum px-5 text-right font-semibold ${r.stock > 0 ? "text-leaf-700" : "text-red-700"}`}>
                  {r.stock}{r.stock > 0 && r.isActive && <span className="block text-xs font-normal text-ink-soft">Ready to send</span>}
                </td>
              </tr>
            ))}
            {demand.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">No one is waiting for a restock right now.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto" aria-labelledby="recent-h">
        <h2 id="recent-h" className="px-5 pt-5 font-bold">Recent requests</h2>
        <table className="mt-3 w-full min-w-[640px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-5 py-2">Requested</th><th>Product · pack</th><th>Shopper</th><th className="px-5">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {recent.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap px-5 py-2.5">{dateTime(a.createdAt)}</td>
                <td>{a.variant.product.name} <span className="text-ink-soft">· {a.variant.label}</span></td>
                <td><span className="tnum">{maskPhone(a.phone)}</span> <span className="text-xs text-ink-faint">{a.userId ? "· customer" : "· guest"}</span></td>
                <td className="px-5">
                  {a.notifiedAt
                    ? <span className="pill bg-leaf-100 text-leaf-800">Sent {date(a.notifiedAt)}</span>
                    : <span className="pill bg-grain-100 text-grain-700">Waiting</span>}
                </td>
              </tr>
            ))}
            {recent.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">No requests yet. Shoppers see a “Notify me” button on out-of-stock packs.</td></tr>}
          </tbody>
        </table>
      </section>
      <p className="text-xs text-ink-faint">Phone numbers are partly hidden. Each shopper can wait on up to 20 packs, and every message has a link to stop alerts. The CSV has demand per pack only, no phone numbers.</p>
    </div>
  );
}
