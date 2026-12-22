import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { istDay, istStart, parseRange } from "@/lib/finance/reports";
import { cashfreeEnabled, configuredGateways, razorpayEnabled, testPaymentsEnabled } from "@/lib/payments/payments";
import { GATEWAYS, gatewayOrder } from "@/lib/payments/gatewayRules";
import { cashfreeMode } from "@/lib/payments/cashfree";
import { siteUrl } from "@/lib/core/site";
import { loadPaymentsDashboard } from "@/lib/payments/reconcile";
import { paymentRecoverySummary } from "@/lib/payments/paymentRecovery";
import { getSettings } from "@/lib/core/settings";
import { pageGuard } from "../guard";
import { PayForm } from "./PayForm";
import { ageText, fmtDate, fmtDay, GATEWAY_LABEL, PeriodFilter, StatusPill, Tabs, Tile } from "./ui";
import { recheckSettlements, recordCodRemittanceAction, simulateSettlement, syncRazorpay } from "../../paymentActions";

export const metadata = { title: "Payments & reconciliation" };

const r2 = (p: number) => rupees(p, { decimals: true });

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("reports");
  const sp = await searchParams;
  const range = parseRange(sp);
  const [d, rec, st] = await Promise.all([
    loadPaymentsDashboard(range),
    paymentRecoverySummary({ start: istStart(range.from), end: new Date(istStart(range.to).getTime() + 86_400_000) }),
    getSettings(),
  ]);
  const s = d.summary;
  const q = new URLSearchParams({ from: range.from, to: range.to }).toString();
  const rzp = razorpayEnabled();
  const devGateway = testPaymentsEnabled();
  const order = gatewayOrder(configuredGateways(), st.paymentGateway);
  const ex = d.exceptions;
  const exceptionCount = ex.mismatches.length + ex.paidNoRecord.length + ex.amountDiffs.length + ex.orphanPayments.length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Payments & profit</h1>
          <p className="text-sm text-ink-soft">{fmtDay(range.from)} – {fmtDay(range.to)} · Indian time</p>
        </div>
        <Tabs active="payments" />
      </div>

      <PeriodFilter base="/admin/payments" from={range.from} to={range.to} preset={range.preset} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Tile label="Collected online" value={rupees(s.collectedOnline)} sub={`${s.paymentsCount} payment${s.paymentsCount === 1 ? "" : "s"} captured in this period`} />
        <Tile label="Gateway fees + GST" value={r2(s.fees + s.feeTax)} sub={`${r2(s.fees)} fees + ${r2(s.feeTax)} GST (GST is claimable as input tax credit)`} />
        <Tile label="Refunds" value={r2(s.refunds)} sub={`${s.refundsCount} refund${s.refundsCount === 1 ? "" : "s"} through the gateway`} />
        <Tile label="Net settled to bank" value={r2(s.netSettled)} sub={`${s.settlementsCount} gateway payout${s.settlementsCount === 1 ? "" : "s"} in this period`} />
        <Tile label="Pending settlement" value={r2(s.pendingSettlement)} sub={`${s.pendingCount} line${s.pendingCount === 1 ? "" : "s"} not paid out yet (all dates, after fees)`} tone={d.unsettled.some((p) => p.age > 3) ? "warn" : undefined} />
        <Tile label="COD to collect from courier" value={rupees(s.codToCollect)} sub={`${s.codToCollectCount} delivered order${s.codToCollectCount === 1 ? "" : "s"} not remitted yet · ${rupees(s.codRemitted)} remitted this period`} tone={d.codPending.some((o) => o.age > 10) ? "warn" : undefined} />
      </div>

      <section className="card grid gap-3 p-5" aria-labelledby="gw-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="gw-h" className="font-bold">Payment gateways</h2>
          <Link href="/admin/settings#paymentGateway" className="text-xs text-ink-soft underline">Which goes first, and customer choice</Link>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(GATEWAYS) as (keyof typeof GATEWAYS)[]).map((g) => {
            const on = g === "RAZORPAY" ? razorpayEnabled() : cashfreeEnabled();
            const pos = order.indexOf(g);
            return (
              <li key={g} className="rounded-md border border-line p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {GATEWAYS[g].label}
                  <span className={`pill ${on ? "bg-leaf-100 text-leaf-800" : "bg-line text-ink-soft"}`}>{on ? (pos === 0 ? "On · customers get this first" : st.paymentGatewayChoice ? "On · customers can choose it" : "On · backup if the first can't open") : "Not set up"}</span>
                  {on && g === "CASHFREE" && <span className="text-xs font-normal text-ink-soft">{cashfreeMode() === "production" ? "live" : "sandbox (test)"}</span>}
                </p>
                <p className="mt-1 text-xs text-ink-soft">
                  {on ? <>Webhook: <code className="break-all">{siteUrl()}{GATEWAYS[g].webhook}</code></> : <>Add {GATEWAYS[g].env.map((e) => <code key={e} className="mr-1">{e}</code>)} to the server&rsquo;s environment{g === "CASHFREE" ? <> (and <code>CASHFREE_ENV=production</code> for live payments)</> : null}.</>}
                </p>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-ink-faint">
          Fees, refunds and payouts below come from Razorpay. Cashfree payments are recorded when they&rsquo;re paid; see its fees, refunds and settlements in the Cashfree dashboard.
          Gift cards are paid through Razorpay.
        </p>
      </section>

      <section className="card grid gap-3 p-5" aria-labelledby="rec-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="rec-h" className="font-bold">Failed-payment recovery</h2>
          <Link href="/admin/settings#payReminderMinutes" className="text-xs text-ink-soft underline">
            {st.payReminderMinutes > 0 ? `Reminder after ${st.payReminderMinutes} min` : "Reminder off"} · {st.payLapsedMessageOn ? "“Not placed” message on" : "“Not placed” message off"}
          </Link>
        </div>
        <dl className="grid gap-3 text-center sm:grid-cols-4">
          {([
            ["Reminders sent", String(rec.reminded)],
            ["Paid after a reminder", `${rec.paidAfter} · ${rupees(rec.paidAfterPaise)}`],
            ["“Not placed” messages", String(rec.lapsed)],
            ["Ordered again within 48 h", String(rec.reordered)],
          ] as const).map(([l, v]) => (
            <div key={l} className="rounded-2xl bg-paper p-3"><dt className="text-xs text-ink-soft">{l}</dt><dd className="tnum text-lg font-bold">{v}</dd></div>
          ))}
        </dl>
        <p className="text-xs text-ink-faint">Website orders placed in this period that weren&apos;t paid straight away. Needs the 5-minute payments job (<code>/api/cron/payments</code>).</p>
      </section>

      {/* Tools */}
      <section className="card grid gap-4 p-5" aria-labelledby="tools-h">
        <h2 id="tools-h" className="font-bold">Fetch and check</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="grid content-start gap-2">
            <h3 className="text-sm font-semibold">Sync from Razorpay</h3>
            <p className="text-xs text-ink-soft">
              {rzp
                ? "Fetches payments, refunds, payouts and payout line items for the chosen period (up to 31 days at a time)."
                : "Not available: Razorpay keys aren't set up (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET). Payments are recorded by the test gateway instead."}
            </p>
            <PayForm action={syncRazorpay} submitLabel="Sync from Razorpay" pendingLabel="Syncing…" buttonClass="btn-ghost" disabled={!rzp}>
              <input type="hidden" name="from" value={range.from} />
              <input type="hidden" name="to" value={range.to} />
            </PayForm>
          </div>
          <div className="grid content-start gap-2">
            <h3 className="text-sm font-semibold">Re-check payouts</h3>
            <p className="text-xs text-ink-soft">Recalculates every payout against its payments, fees and refunds and saves the result.</p>
            <PayForm action={recheckSettlements} submitLabel="Re-check all" pendingLabel="Checking…" buttonClass="btn-ghost" />
          </div>
          {devGateway && (
            <div className="grid content-start gap-2 rounded-xl border border-dashed border-grain-300 bg-grain-50 p-3">
              <h3 className="text-sm font-semibold">Simulate settlement <span className="pill bg-grain-100 text-grain-700">Development only</span></h3>
              <p className="text-xs text-ink-soft">Bundles every unsettled test-gateway payment into one payout, like Razorpay would.</p>
              <PayForm action={simulateSettlement} submitLabel="Simulate settlement" pendingLabel="Creating…" buttonClass="btn-ghost">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="short" /> Pay ₹1 short (to see a mismatch)</label>
              </PayForm>
            </div>
          )}
        </div>
      </section>

      {/* Exceptions */}
      <section className="card overflow-hidden" aria-labelledby="ex-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="ex-h" className="font-bold">Exceptions</h2>
          <span className={`pill ${exceptionCount ? "bg-red-50 text-red-700" : "bg-leaf-50 text-leaf-800"}`}>{exceptionCount ? `${exceptionCount} to look at` : "All clear"}</span>
        </div>
        {exceptionCount === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">No mismatched payouts, missing payment records or amount differences.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {ex.mismatches.map((m) => (
              <li key={m.id} className="grid gap-0.5 px-5 py-3">
                <span><b>Payout doesn&apos;t match</b> · {GATEWAY_LABEL[m.gateway] ?? m.gateway} <span className="font-mono text-xs">{m.settlementId}</span> on {fmtDate(m.settledAt)}</span>
                <span className="text-ink-soft">{m.math.note}</span>
              </li>
            ))}
            {ex.paidNoRecord.map((o) => (
              <li key={o.id} className="grid gap-0.5 px-5 py-3">
                <span><b>Paid online, no gateway record</b> · <Link className="font-semibold text-leaf-700 underline" href={`/admin/orders/${o.id}`}>{o.number}</Link> · {r2(o.totalPaise)} · {fmtDate(o.createdAt)}</span>
                <span className="text-ink-soft">Payment ref {o.paymentRef ?? "none"}. {rzp ? "Sync from Razorpay to fetch it; if it still doesn't appear, check the payment in the Razorpay dashboard." : "Orders paid before payment tracking started will show here."}</span>
              </li>
            ))}
            {ex.amountDiffs.map((p) => (
              <li key={p.id} className="grid gap-0.5 px-5 py-3">
                <span><b>Amount differs from order total</b> · <Link className="font-semibold text-leaf-700 underline" href={`/admin/orders/${p.order!.id}`}>{p.order!.number}</Link></span>
                <span className="tnum text-ink-soft">Gateway {r2(p.amountPaise)} vs order {r2(p.order!.totalPaise)} ({p.diff > 0 ? "+" : "−"}{r2(Math.abs(p.diff))}) · <span className="font-mono text-xs">{p.paymentId}</span></span>
              </li>
            ))}
            {ex.orphanPayments.map((p) => (
              <li key={p.id} className="grid gap-0.5 px-5 py-3">
                <span><b>Payment not linked to any order</b> · <span className="font-mono text-xs">{p.paymentId}</span> · {r2(p.amountPaise)} · {fmtDate(p.capturedAt)}</span>
                <span className="text-ink-soft">Find the customer in the Razorpay dashboard; it may be a payment for an order that was cancelled or created outside the store.</span>
              </li>
            ))}
          </ul>
        )}
        {ex.paidNoRecord.length > 0 && <p className="border-t border-line px-5 py-2 text-xs text-ink-faint">“Paid online, no gateway record” only lists orders placed in the chosen period.</p>}
      </section>

      {/* Settlements */}
      <section className="card overflow-hidden" aria-labelledby="setl-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="setl-h" className="font-bold">Payouts in this period</h2>
          <a href={`/api/admin/payments/export?kind=settlements&${q}`} className="text-sm font-semibold text-leaf-700 underline">Download CSV</a>
        </div>
        {d.settlements.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">No payouts or COD remittances were received in this period.</p>
        ) : (
          <ul className="divide-y divide-line">
            {d.settlements.map((st) => (
              <li key={st.id}>
                <details className="group">
                  <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-leaf-50 sm:grid-cols-[8rem_1fr_auto_auto]">
                    <span className="text-sm">{fmtDate(st.settledAt)}</span>
                    <span className="order-3 col-span-2 min-w-0 text-xs text-ink-soft sm:order-none sm:col-span-1">
                      {GATEWAY_LABEL[st.gateway] ?? st.gateway} · <span className="font-mono">{st.settlementId}</span>{st.utr ? <> · UTR <span className="font-mono">{st.utr}</span></> : null} · {st.math.count} line{st.math.count === 1 ? "" : "s"}
                    </span>
                    <span className="tnum text-right font-semibold">{r2(st.amountPaise)}</span>
                    <span className="flex items-center gap-2"><StatusPill status={st.math.status} /><span aria-hidden className="text-ink-faint transition group-open:rotate-90">›</span></span>
                  </summary>
                  <div className="grid gap-3 border-t border-line bg-paper px-5 py-4 text-sm">
                    <p className={st.math.status === "MISMATCH" ? "text-red-700" : "text-ink-soft"}>{st.math.note}</p>
                    <dl className="tnum grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-6">
                      <dt className="text-ink-soft">Payments</dt><dd>{r2(st.math.gross)}</dd>
                      <dt className="text-ink-soft">− Fees</dt><dd>{r2(st.math.fees)}</dd>
                      <dt className="text-ink-soft">− GST on fees</dt><dd>{r2(st.math.tax)}</dd>
                      <dt className="text-ink-soft">− Refunds</dt><dd>{r2(st.math.refunds)}</dd>
                      <dt className="text-ink-soft">= Expected</dt><dd className="font-semibold">{r2(st.math.expected)}</dd>
                      <dt className="text-ink-soft">Received</dt><dd className="font-semibold">{r2(st.amountPaise)}</dd>
                    </dl>
                    {st.payments.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px] text-sm">
                          <caption className="sr-only">Payments in payout {st.settlementId}</caption>
                          <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="py-1.5 pr-3">Payment</th><th className="pr-3">Order</th><th className="pr-3">Type</th><th className="pr-3 text-right">Amount</th><th className="pr-3 text-right">Fee</th><th className="text-right">GST</th></tr></thead>
                          <tbody className="tnum divide-y divide-line">
                            {st.payments.map((p) => (
                              <tr key={p.id}>
                                <td className="py-1.5 pr-3 font-mono text-xs">{p.paymentId}</td>
                                <td className="pr-3">{p.order ? <Link href={`/admin/orders/${p.order.id}`} className="text-leaf-700 underline">{p.order.number}</Link> : "—"}</td>
                                <td className="pr-3 text-xs">{p.kind === "REFUND" ? "Refund" : p.method ?? "Payment"}</td>
                                <td className={`pr-3 text-right ${p.kind === "REFUND" ? "text-red-700" : ""}`}>{p.kind === "REFUND" ? "−" : ""}{r2(p.amountPaise)}</td>
                                <td className="pr-3 text-right">{r2(p.feePaise)}</td>
                                <td className="text-right">{r2(p.taxPaise)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Unsettled */}
      <section className="card overflow-hidden" aria-labelledby="uns-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="uns-h" className="font-bold">Captured, not paid out yet</h2>
          <a href={`/api/admin/payments/export?kind=payments&${q}`} className="text-sm font-semibold text-leaf-700 underline">Download payments CSV</a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Captured</th><th>Payment</th><th>Order</th><th className="text-right">Amount</th><th className="text-right">Fee + GST</th><th className="text-right">Net</th><th className="px-5 text-right">Age</th></tr></thead>
            <tbody className="tnum divide-y divide-line">
              {d.unsettled.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap px-5 py-2">{fmtDate(p.capturedAt)}</td>
                  <td className="font-mono text-xs">{p.paymentId}{p.kind === "REFUND" && <span className="pill ml-1 bg-red-50 font-sans text-red-700">Refund</span>}{p.gateway === "TEST" && <span className="pill ml-1 bg-grain-100 font-sans text-grain-700">Test</span>}</td>
                  <td>{p.order ? <Link href={`/admin/orders/${p.order.id}`} className="text-leaf-700 underline">{p.order.number}</Link> : "—"}</td>
                  <td className="text-right">{r2(p.amountPaise)}</td>
                  <td className="text-right">{r2(p.feePaise + p.taxPaise)}</td>
                  <td className="text-right font-semibold">{r2(p.net)}</td>
                  <td className={`px-5 text-right ${p.age > 3 ? "font-semibold text-red-700" : ""}`}>{ageText(p.age)}</td>
                </tr>
              ))}
              {d.unsettled.length === 0 && <tr><td colSpan={7} className="px-5 py-6 text-center text-ink-soft">Everything captured has been paid out.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-2 text-xs text-ink-faint">Razorpay usually pays out 2–3 working days after capture. Older items are shown in red.</p>
      </section>

      {/* COD */}
      <div className="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
        <section className="card overflow-hidden" aria-labelledby="cod-h">
          <h2 id="cod-h" className="border-b border-line px-5 py-3 font-bold">COD delivered, cash not remitted</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Order</th><th>Courier / AWB</th><th>Delivered</th><th className="text-right">To collect</th><th className="px-5 text-right">Age</th></tr></thead>
              <tbody className="tnum divide-y divide-line">
                {d.codPending.map((o) => (
                  <tr key={o.id}>
                    <td className="px-5 py-2"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link><span className="block font-sans text-xs text-ink-faint">{o.shipName}</span></td>
                    <td className="text-xs">{o.courier ?? "—"}{o.awb ? <span className="block font-mono">{o.awb}</span> : null}</td>
                    <td className="whitespace-nowrap">{fmtDate(o.since)}</td>
                    <td className="text-right">{r2(o.totalPaise - o.amountPaidPaise)}{o.amountPaidPaise > 0 && <span className="block font-sans text-xs text-ink-faint">of {r2(o.totalPaise)} (advance paid)</span>}</td>
                    <td className={`px-5 text-right ${o.age > 10 ? "font-semibold text-red-700" : ""}`}>{ageText(o.age)}</td>
                  </tr>
                ))}
                {d.codPending.length === 0 && <tr><td colSpan={5} className="px-5 py-6 text-center text-ink-soft">No delivered COD orders are waiting for remittance.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-5 py-2 text-xs text-ink-faint">Couriers usually remit COD cash weekly. Orders waiting more than 10 days are shown in red.</p>
        </section>

        <section className="card grid content-start gap-3 p-5" aria-labelledby="rem-h">
          <h2 id="rem-h" className="font-bold">Record COD remittance</h2>
          <p className="text-xs text-ink-soft">When the courier pays COD cash into your bank, enter it here with the orders it covers. Those orders are marked as cash received.</p>
          <PayForm action={recordCodRemittanceAction} submitLabel="Record remittance" pendingLabel="Recording…" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="rem-date" className="label">Date received</label><input id="rem-date" name="date" type="date" required defaultValue={istDay(new Date())} className="input" /></div>
              <div><label htmlFor="rem-amount" className="label">Amount (₹)</label><input id="rem-amount" name="amount" inputMode="decimal" required placeholder="12450.00" className="input tnum" /></div>
              <div><label htmlFor="rem-utr" className="label">Bank UTR / reference</label><input id="rem-utr" name="utr" required maxLength={40} autoComplete="off" className="input font-mono" /></div>
              <div><label htmlFor="rem-courier" className="label">Courier (optional)</label><input id="rem-courier" name="courier" maxLength={60} placeholder="Shiprocket" className="input" /></div>
            </div>
            <div>
              <label htmlFor="rem-orders" className="label">Order numbers</label>
              <textarea id="rem-orders" name="orders" required rows={4} aria-describedby="rem-orders-hint" className="input font-mono" placeholder={d.codPending.slice(0, 3).map((o) => o.number).join("\n") || "One per line, or separated by commas"} />
              <p id="rem-orders-hint" className="mt-1 text-xs text-ink-faint">One per line or separated by commas. Copy them from the courier&apos;s remittance report.</p>
            </div>
          </PayForm>
        </section>
      </div>
    </div>
  );
}
