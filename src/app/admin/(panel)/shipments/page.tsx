import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { ActionForm } from "../orders/ActionForm";
import { SelectAll } from "../orders/SelectAll";
import { bookCourier, bulkBookCourier, refreshTracking, bulkRefreshTracking, markRtoReceived, saveBlockedCouriers } from "../../shipmentActions";
import { getSettings } from "@/lib/core/settings";
import { COURIER_RULES, MIN_SHIPMENTS_FOR_RTO, STATS_DAYS, isCourierRule, rtoPct } from "@/lib/shipping/courierChoice";
import { BLOCKED_COURIERS_KEY, courierStats } from "@/lib/shipping/courierStats";
import { NdrActions, NDR_STATUS_LABEL, codeLabel, dt } from "./parts";
import { PROVIDER_LABEL } from "@/lib/shipping/courier/types";
import { shiprocketConfigured } from "@/lib/shipping/courier/config";

export const metadata = { title: "Shipments & NDR" };
export const dynamic = "force-dynamic";

const TABS = [
  { key: "ready", label: "Ready to ship" },
  { key: "transit", label: "In transit" },
  { key: "ndr", label: "NDR action needed" },
  { key: "rto", label: "RTO" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const LIMIT = 100;
const DAY = 86400_000;
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : "—");

async function analytics(days: number) {
  const since = new Date(Date.now() - days * DAY);
  const rows = await db.order.findMany({
    where: { shippedAt: { gte: since } },
    select: { status: true, shippedAt: true, deliveredAt: true, ndrAttempts: true, shipPincode: true, events: { where: { status: "RTO" }, select: { id: true }, take: 1 } },
  });
  const shipped = rows.length;
  const delivered = rows.filter((r) => r.deliveredAt || ["DELIVERED", "RETURN_REQUESTED"].includes(r.status));
  const rto = rows.filter((r) => r.events.length > 0);
  const ndr = rows.filter((r) => r.ndrAttempts > 0).length;
  const timed = delivered.filter((r) => r.deliveredAt && r.shippedAt);
  const avgDays = timed.length ? timed.reduce((s, r) => s + (+r.deliveredAt! - +r.shippedAt!) / DAY, 0) / timed.length : null;
  const byPrefix = new Map<string, { rto: number; shipped: number }>();
  for (const r of rows) {
    const k = r.shipPincode.slice(0, 3);
    const v = byPrefix.get(k) ?? { rto: 0, shipped: 0 };
    v.shipped++;
    if (r.events.length) v.rto++;
    byPrefix.set(k, v);
  }
  const topRto = [...byPrefix.entries()].filter(([, v]) => v.rto > 0).sort((a, b) => b[1].rto - a[1].rto || b[1].shipped - a[1].shipped).slice(0, 5);
  return { shipped, delivered: delivered.length, rto: rto.length, ndr, avgDays, topRto };
}

export default async function Shipments({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : "ready";
  const days = sp.days === "90" ? 90 : 30;
  const notice = typeof sp.notice === "string" ? sp.notice.slice(0, 600) : null;

  const [countReady, countTransit, countNdr, countRto, stats] = await Promise.all([
    db.order.count({ where: { status: "PACKED", deliveryMode: "COURIER" } }),
    db.order.count({ where: { status: "SHIPPED", deliveryMode: "COURIER", NOT: { ndrStatus: "OPEN" } } }),
    db.order.count({ where: { status: "SHIPPED", ndrStatus: "OPEN" } }),
    db.order.count({ where: { status: "RTO" } }),
    analytics(days),
  ]);
  const counts: Record<Tab, number> = { ready: countReady, transit: countTransit, ndr: countNdr, rto: countRto };
  const href = (t: Tab, d = days) => `/admin/shipments?tab=${t}${d === 90 ? "&days=90" : ""}`;
  const keep = (
    <>
      <input type="hidden" name="tab" value={tab} />
      <input type="hidden" name="days" value={days} />
    </>
  );

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Shipments & NDR</h1>
          <p className="text-sm text-ink-soft">
            Courier: <b className="text-ink">{shiprocketConfigured() ? "Shiprocket" : process.env.NODE_ENV === "production" ? "not set up (enter AWBs by hand)" : PROVIDER_LABEL.TEST}</b>
          </p>
        </div>
        <nav aria-label="Analytics period" className="flex gap-2 text-sm">
          {[30, 90].map((d) => (
            <Link key={d} href={href(tab, d)} aria-current={days === d ? "true" : undefined} className={`pill border px-3 py-1 ${days === d ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`}>Last {d} days</Link>
          ))}
        </nav>
      </div>

      {notice && <p role="status" className="rounded-lg border border-leaf-200 bg-leaf-50 px-4 py-3 text-sm text-leaf-800">{notice}</p>}

      <section aria-label={`Delivery performance, last ${days} days`} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Shipped" value={String(stats.shipped)} hint={`booked in the last ${days} days`} />
        <Stat label="Delivered" value={pct(stats.delivered, stats.shipped)} hint={`${stats.delivered} orders`} />
        <Stat label="NDR rate" value={pct(stats.ndr, stats.shipped)} hint={`${stats.ndr} with a failed attempt`} />
        <Stat label="RTO rate" value={pct(stats.rto, stats.shipped)} hint={`${stats.rto} returned`} tone={stats.shipped && stats.rto / stats.shipped > 0.1 ? "bad" : undefined} />
        <Stat label="Avg. days to deliver" value={stats.avgDays === null ? "—" : stats.avgDays.toFixed(1)} hint="from booking to delivery" />
        <div className="card p-4 sm:col-span-2 lg:col-span-5">
          <h2 className="text-sm font-bold">RTO by pincode area (first 3 digits)</h2>
          {stats.topRto.length === 0 ? (
            <p className="mt-1 text-sm text-ink-soft">No returns in this period.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2 text-sm">
              {stats.topRto.map(([p, v]) => (
                <li key={p} className="tnum rounded-lg border border-line px-3 py-1.5"><b className="font-mono">{p}xxx</b> · {v.rto} of {v.shipped} ({pct(v.rto, v.shipped)})</li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <nav aria-label="Shipment lists" className="flex flex-wrap gap-2 border-b border-line pb-3 text-sm">
        {TABS.map((t) => (
          <Link key={t.key} href={href(t.key)} aria-current={tab === t.key ? "page" : undefined} className={`pill border px-3 py-1.5 ${tab === t.key ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`}>
            {t.label} <span className={`ml-1.5 tnum ${t.key === "ndr" && counts.ndr > 0 && tab !== t.key ? "font-bold text-red-700" : ""}`}>{counts[t.key]}</span>
          </Link>
        ))}
      </nav>

      {tab === "ready" && <ReadyList keep={keep} />}
      {tab === "ready" && <CourierChoice />}
      {tab === "transit" && <TransitList keep={keep} />}
      {tab === "ndr" && <NdrList />}
      {tab === "rto" && <RtoList />}
    </div>

  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "bad" }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className={`tnum mt-1 text-2xl font-bold ${tone === "bad" ? "text-red-700" : ""}`}>{value}</p>
      <p className="text-xs text-ink-faint">{hint}</p>
    </div>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="card p-6 text-center text-sm text-ink-soft">{children}</p>;

async function ReadyList({ keep }: { keep: React.ReactNode }) {
  const orders = await db.order.findMany({
    // Local deliveries (our own riders) are sent out from Orders → Local deliveries, never booked with a courier.
    where: { status: "PACKED", deliveryMode: "COURIER" },
    orderBy: { createdAt: "asc" },
    take: LIMIT,
    include: { items: { select: { qty: true, variant: { select: { weightGrams: true } } } } },
  });
  if (!orders.length) return <Empty>No packed orders waiting for a courier. Local deliveries go out from <Link href="/admin/local-deliveries" className="text-leaf-700 underline">Local deliveries</Link>.</Empty>;
  return (
    <section className="grid gap-3">
      <form id="bulk-book" className="flex flex-wrap items-center gap-2 text-sm" aria-label="Book courier for selected orders">
        {keep}
        <span className="text-ink-soft">Selected orders:</span>
        <button formAction={bulkBookCourier} className="btn-primary px-3 py-1.5">Book selected</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="w-10 pl-4"><SelectAll form="bulk-book" /></th><th className="py-3">Order</th><th>Ship to</th><th>Payment</th><th className="text-right">Weight</th><th className="px-4">Courier</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => {
              const grams = Math.max(100, o.items.reduce((s, i) => s + i.variant.weightGrams * i.qty, 0));
              const blocked = o.needsEwayBill && !o.ewayBillNo;
              return (
                <tr key={o.id} className="align-top">
                  <td className="pl-4 pt-4"><input type="checkbox" name="ids" value={o.id} form="bulk-book" aria-label={`Select order ${o.number}`} disabled={blocked} /></td>
                  <td className="py-3"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link><span className="block text-xs text-ink-faint">{o.createdAt.toLocaleDateString("en-IN")}</span></td>
                  <td className="py-3">{o.shipName}<span className="block text-xs text-ink-faint">{o.shipCity}, {o.shipPincode}</span></td>
                  <td className="py-3">{o.paymentMethod === "COD" ? <span className="pill bg-grain-50 text-grain-700">COD {rupees(Math.max(0, o.totalPaise - o.amountPaidPaise))}</span> : <span className="text-ink-soft">Prepaid</span>}</td>
                  <td className="tnum py-3 text-right">{(grams / 1000).toFixed(2)} kg</td>
                  <td className="px-4 py-2">
                    {blocked ? (
                      <Link href={`/admin/orders/${o.id}`} className="text-xs text-grain-700 underline">Add e-way bill first</Link>
                    ) : (<>
                      <ActionForm action={bookCourier} submitLabel="Book courier" pendingLabel="Booking…" className="grid gap-1" buttonClass="btn-ghost px-3 py-1.5">
                        <input type="hidden" name="id" value={o.id} />
                      </ActionForm>
                      <Link href={`/admin/shipments/choose/${o.id}`} className="mt-1 block text-xs text-leaf-700 underline">Compare couriers</Link>
                    </>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

async function TransitList({ keep }: { keep: React.ReactNode }) {
  const orders = await db.order.findMany({
    where: { status: "SHIPPED", deliveryMode: "COURIER", NOT: { ndrStatus: "OPEN" } },
    orderBy: { shippedAt: "asc" },
    take: LIMIT,
    include: { shipmentEvents: { orderBy: { at: "desc" }, take: 1 } },
  });
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <form id="bulk-track" className="flex flex-wrap items-center gap-2" aria-label="Refresh tracking for selected shipments">
          {keep}
          <button formAction={bulkRefreshTracking} className="btn-ghost px-3 py-1.5">Refresh selected</button>
        </form>
        <form action={bulkRefreshTracking}>
          {keep}
          <input type="hidden" name="all" value="1" />
          <button className="btn-primary px-3 py-1.5">Refresh all</button>
        </form>
        <span className="text-xs text-ink-faint">Tracking also refreshes automatically every hour or two.</span>
      </div>
      {!orders.length ? (
        <Empty>Nothing in transit.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="w-10 pl-4"><SelectAll form="bulk-track" /></th><th className="py-3">Order</th><th>Courier · AWB</th><th>Shipped</th><th>Latest update</th><th className="px-4">Tracking</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((o) => {
                const last = o.shipmentEvents[0];
                const daysOut = o.shippedAt ? Math.floor((Date.now() - +o.shippedAt) / DAY) : null;
                return (
                  <tr key={o.id} className="align-top">
                    <td className="pl-4 pt-4"><input type="checkbox" name="ids" value={o.id} form="bulk-track" aria-label={`Select order ${o.number}`} disabled={!o.shipProvider} /></td>
                    <td className="py-3"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link><span className="block text-xs text-ink-faint">{o.shipCity}, {o.shipPincode}</span></td>
                    <td className="py-3">{o.courier}<span className="block font-mono text-xs">{o.trackingUrl ? <a href={o.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-leaf-700 underline">{o.awb}</a> : o.awb}</span></td>
                    <td className="tnum py-3">{o.shippedAt ? <>{o.shippedAt.toLocaleDateString("en-IN")}<span className={`block text-xs ${daysOut !== null && daysOut > 7 ? "font-semibold text-red-700" : "text-ink-faint"}`}>{daysOut} day{daysOut === 1 ? "" : "s"} ago</span></> : "—"}</td>
                    <td className="py-3">
                      {last ? <><b>{codeLabel(last.code, last.status)}</b>{last.location ? ` · ${last.location}` : ""}<span className="block text-xs text-ink-faint">{dt(last.at)}</span></> : <span className="text-ink-faint">No scans yet</span>}
                      {o.ndrStatus && o.ndrStatus !== "RESOLVED" && <span className="pill mt-1 bg-grain-50 text-grain-700">{NDR_STATUS_LABEL[o.ndrStatus]}</span>}
                    </td>
                    <td className="px-4 py-2">
                      {o.shipProvider ? (
                        <ActionForm action={refreshTracking} submitLabel="Refresh tracking" pendingLabel="Checking…" className="grid gap-1" buttonClass="btn-ghost px-3 py-1.5">
                          <input type="hidden" name="id" value={o.id} />
                          {o.lastTrackedAt && <span className="text-[11px] text-ink-faint">checked {dt(o.lastTrackedAt)}</span>}
                        </ActionForm>
                      ) : (
                        <span className="text-xs text-ink-faint">Entered by hand: track on the courier’s site</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

async function NdrList() {
  const orders = await db.order.findMany({
    where: { status: "SHIPPED", ndrStatus: "OPEN" },
    orderBy: { ndrAt: "asc" },
    take: LIMIT,
  });
  if (!orders.length) return <Empty>No failed deliveries waiting for an instruction.</Empty>;
  return (
    <section className="grid gap-4">
      {orders.map((o) => (
        <article key={o.id} className="card grid gap-3 p-4" aria-labelledby={`ndr-${o.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id={`ndr-${o.id}`} className="font-bold"><Link href={`/admin/orders/${o.id}`} className="text-leaf-700 underline">{o.number}</Link> · {o.shipName}</h2>
              <p className="text-sm text-ink-soft">
                <a href={`tel:+91${o.shipPhone}`} className="tnum underline">{o.shipPhone}</a> · {o.shipCity}, {o.shipPincode} · {o.paymentMethod === "COD" ? `COD ${rupees(Math.max(0, o.totalPaise - o.amountPaidPaise))}` : "Prepaid"}
              </p>
              <p className="text-xs text-ink-faint">{o.courier} · AWB <span className="font-mono">{o.awb}</span></p>
            </div>
            <div className="text-right text-sm">
              <p className="font-semibold text-red-700">{o.ndrReason ?? "Delivery failed"}</p>
              <p className="tnum text-xs text-ink-soft">Attempt {o.ndrAttempts}{o.ndrAt ? ` · ${dt(o.ndrAt)}` : ""}</p>
            </div>
          </div>
          <NdrActions orderId={o.id} attempts={o.ndrAttempts} phone={o.shipPhone} reason={o.ndrReason} idPrefix={`n-${o.id}`} />
        </article>
      ))}
    </section>
  );
}

async function RtoList() {
  const orders = await db.order.findMany({
    where: { status: "RTO" },
    orderBy: { updatedAt: "asc" },
    take: LIMIT,
    include: { shipmentEvents: { where: { code: "RTO_DELIVERED" }, select: { at: true }, take: 1 } },
  });
  if (!orders.length) return <Empty>No parcels returning to origin.</Empty>;
  const back = orders.filter((o) => o.shipmentEvents.length > 0);
  const moving = orders.filter((o) => o.shipmentEvents.length === 0);
  const row = (o: (typeof orders)[number]) => (
    <li key={o.id} className="grid gap-3 p-4 sm:grid-cols-[1fr_280px]">
      <div className="text-sm">
        <p><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link> · {o.shipName} · {o.shipCity}, {o.shipPincode}</p>
        <p className="text-ink-soft">{o.rtoReason ?? "Returned by courier"}</p>
        <p className="text-xs text-ink-faint">
          {o.courier} · AWB <span className="font-mono">{o.awb}</span> · {o.paymentMethod === "COD" ? "COD (nothing to refund)" : `Prepaid ${rupees(o.totalPaise)}: refund after receipt`}
          {o.shipmentEvents[0] ? ` · back at origin ${dt(o.shipmentEvents[0].at)}` : ""}
        </p>
      </div>
      <ActionForm action={markRtoReceived} submitLabel="Mark received back" pendingLabel="Saving…" className="grid content-start gap-2" buttonClass={o.shipmentEvents.length ? "btn-primary" : "btn-ghost"}>
        <input type="hidden" name="id" value={o.id} />
        <label htmlFor={`rto-${o.id}`} className="sr-only">Condition note</label>
        <input id={`rto-${o.id}`} name="note" className="input" maxLength={200} placeholder="Condition on receipt (optional)" />
      </ActionForm>
    </li>
  );
  return (
    <div className="grid gap-5">
      <section className="card" aria-labelledby="rto-back">
        <h2 id="rto-back" className="border-b border-line px-4 py-3 font-bold">Received back by courier: check and restock ({back.length})</h2>
        {back.length ? <ul className="divide-y divide-line">{back.map(row)}</ul> : <p className="p-4 text-sm text-ink-soft">None yet.</p>}
      </section>
      <section className="card" aria-labelledby="rto-moving">
        <h2 id="rto-moving" className="border-b border-line px-4 py-3 font-bold">On the way back ({moving.length})</h2>
        {moving.length ? <ul className="divide-y divide-line">{moving.map(row)}</ul> : <p className="p-4 text-sm text-ink-soft">None.</p>}
        <p className="border-t border-line px-4 py-2 text-xs text-ink-faint">Marking received back cancels the order and puts its stock back. Prepaid orders then show a refund to record on the order page.</p>
      </section>
    </div>
  );
}

/** The store's courier rule, blocked couriers, and how each courier has done for us lately. */
async function CourierChoice() {
  const [s, blockedRow, stats] = await Promise.all([getSettings(), db.setting.findUnique({ where: { key: BLOCKED_COURIERS_KEY } }), courierStats()]);
  const rule = isCourierRule(s.courierRule) ? s.courierRule : 0;
  const rows = [...stats.values()].sort((a, b) => b.shipped - a.shipped);
  return (
    <section aria-labelledby="courier-choice" className="grid gap-3 xl:grid-cols-[1fr_1.4fr]">
      <div className="card grid content-start gap-3 p-4">
        <h2 id="courier-choice" className="font-bold">Courier choice</h2>
        <p className="text-sm">
          Rule: <b>{COURIER_RULES[rule].label}</b>. <span className="text-ink-soft">{COURIER_RULES[rule].hint}</span>
          {s.courierMaxRtoPct > 0 && <> Couriers with more than <b>{s.courierMaxRtoPct}%</b> of our parcels returned (after {MIN_SHIPMENTS_FOR_RTO}+ parcels) are left out.</>}{" "}
          <Link href="/admin/settings#courierRule" className="text-leaf-700 underline">Change in Settings</Link>
        </p>
        <p className="text-xs text-ink-soft">“Book courier” and “Book selected” use this rule. “Compare couriers” shows every option for one order so you can pick another.</p>
        <ActionForm action={saveBlockedCouriers} submitLabel="Save blocked couriers" pendingLabel="Saving…" className="grid gap-2" buttonClass="btn-ghost px-3 py-1.5">
          <label htmlFor="blocked" className="text-sm font-semibold">Never use these couriers</label>
          <textarea id="blocked" name="blocked" rows={3} maxLength={2000} defaultValue={blockedRow?.value ?? ""} placeholder={"One per line, e.g.\nEcom Express"} className="input" />
          <span className="text-xs text-ink-faint">A name blocks every courier containing it (“delhivery” blocks Delhivery Surface and Delhivery Air). If every courier for an order is blocked, the parcel still ships with the best of them.</span>
        </ActionForm>
      </div>
      <div className="card overflow-x-auto">
        <h2 className="px-4 pt-4 font-bold">Courier performance (last {STATS_DAYS} days)</h2>
        {rows.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">No courier parcels shipped in this period.</p>
        ) : (
          <table className="mt-2 w-full min-w-[520px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="py-2 pl-4">Courier</th><th className="text-right">Shipped</th><th className="text-right">Delivered</th><th className="text-right">RTO</th><th className="px-4 text-right">Avg. days</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const rto = rtoPct(r) ?? 0;
                const bad = r.shipped >= MIN_SHIPMENTS_FOR_RTO && (s.courierMaxRtoPct > 0 ? rto > s.courierMaxRtoPct : rto > 10);
                return (
                  <tr key={r.name}>
                    <td className="py-2 pl-4 font-semibold">{r.name}</td>
                    <td className="tnum text-right">{r.shipped}</td>
                    <td className="tnum text-right">{pct(r.delivered, r.shipped)}</td>
                    <td className={`tnum text-right ${bad ? "font-bold text-red-700" : ""}`}>{pct(r.rto, r.shipped)}</td>
                    <td className="tnum px-4 text-right">{r.avgDays === null ? "—" : r.avgDays.toFixed(1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="px-4 py-3 text-xs text-ink-faint">RTO = parcels that came back to us. Rates count only after {MIN_SHIPMENTS_FOR_RTO} parcels when the rule leaves couriers out.</p>
      </div>
    </section>
  );
}
