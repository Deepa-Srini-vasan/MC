import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { normalisePhone } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { codAdvanceFor, flagLabel, parseFlags, riskyPincodePrefixes, scoreCod, RISK_RULES } from "@/lib/orders/codRisk";
import { pageGuard } from "../guard";
import { CodToggleForm } from "./CodForms";
import { RiskBadge } from "./RiskBadge";
import { RowActions } from "../RowActions";

export const metadata = { title: "COD risk" };

const MODE_LABEL = ["Off: no advance is asked for", "Only for risky orders", "On every COD order"];
const pct = (n: number) => `${Math.round(n * 100)}%`;
const dateTime = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default async function CodRisk({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("orders");
  const sp = await searchParams;
  const s = await getSettings();
  const high = sp.risk === "high";
  const checkPhone = sp.phone ? normalisePhone(sp.phone) : null;
  const checkAmount = Math.max(0, Math.round(Number(sp.amount) * 100) || 0);

  const [orders, disabled, pincodes, checkUser] = await Promise.all([
    db.order.findMany({
      where: { paymentMethod: "COD", riskScore: high ? { gte: s.codRiskAdvanceScore } : { not: null } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, number: true, createdAt: true, status: true, totalPaise: true, shipName: true, shipPhone: true, shipPincode: true,
        riskScore: true, riskFlags: true, codAdvancePaise: true, codAdvancePaid: true,
      },
    }),
    db.user.findMany({ where: { codDisabled: true, role: "CUSTOMER" }, orderBy: { name: "asc" }, take: 200, select: { id: true, name: true, phone: true, codDisabledReason: true, blocked: true } }),
    riskyPincodePrefixes(),
    checkPhone ? db.user.findUnique({ where: { phone: checkPhone }, select: { id: true, name: true, phone: true, codDisabled: true, role: true } }) : null,
  ]);

  let check: Awaited<ReturnType<typeof scoreCod>> | null = null;
  let checkAddress: { line1: string; line2: string | null; pincode: string } | null = null;
  if (checkPhone) {
    const last = await db.order.findFirst({
      where: { OR: [{ shipPhone: checkPhone }, ...(checkUser ? [{ userId: checkUser.id }] : [])] },
      orderBy: { createdAt: "desc" },
      select: { shipLine1: true, shipLine2: true, shipPincode: true },
    });
    const addr = last
      ? { line1: last.shipLine1, line2: last.shipLine2, pincode: last.shipPincode }
      : checkUser ? await db.address.findFirst({ where: { userId: checkUser.id }, orderBy: { isDefault: "desc" }, select: { line1: true, line2: true, pincode: true } }) : null;
    checkAddress = addr;
    check = await scoreCod({
      userId: checkUser?.id ?? null, phone: checkPhone, pincode: addr?.pincode ?? "", totalPaise: checkAmount,
      address: addr ?? { line1: "", line2: null }, settings: s,
    });
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">COD risk</h1>
          <p className="text-sm text-ink-soft">Every cash-on-delivery order is scored 0–100 at checkout from the customer&apos;s history, the area&apos;s returns and the address.</p>
        </div>
        <Link href="/admin/settings" className="btn-ghost py-1.5">Change settings</Link>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Current settings">
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Partial COD</p><p className="mt-1 font-bold">{MODE_LABEL[s.partialCodMode] ?? s.partialCodMode}</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Advance</p>
          <p className="tnum mt-1 font-bold">{rupees(s.partialCodAdvancePaise)}{s.partialCodAdvancePct > 0 ? ` or ${s.partialCodAdvancePct}% if more` : ""}</p>
          <p className="tnum text-xs text-ink-faint">e.g. {rupees(codAdvanceFor(150000, s))} on a ₹1,500 order</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Score thresholds</p>
          <p className="tnum mt-1 font-bold">Advance at {s.codRiskAdvanceScore}+ · no COD at {s.codRiskBlockScore}+</p></div>
        <div className="card p-4"><p className="text-xs uppercase text-ink-soft">Pay-online discount</p>
          <p className="tnum mt-1 font-bold">{s.prepaidDiscountPaise ? rupees(s.prepaidDiscountPaise) : "Off"}</p>
          <p className="tnum text-xs text-ink-faint">COD fee {rupees(s.codFeePaise)}</p></div>
      </section>

      <section className="card grid gap-3 p-5">
        <h2 className="font-bold">Check a customer</h2>
        <form className="flex flex-wrap items-end gap-2">
          <div><label htmlFor="chk-phone" className="label">Mobile number</label>
            <input id="chk-phone" name="phone" defaultValue={sp.phone ?? ""} className="input tnum w-44" inputMode="tel" maxLength={14} placeholder="98765 43210" required /></div>
          <div><label htmlFor="chk-amt" className="label">Order value ₹ (optional)</label>
            <input id="chk-amt" name="amount" type="number" min={0} step="1" defaultValue={sp.amount ?? ""} className="input tnum w-36" /></div>
          {high && <input type="hidden" name="risk" value="high" />}
          <button className="btn-primary">Check</button>
        </form>
        {sp.phone && !checkPhone && <p className="text-sm text-red-700" role="alert">Enter a valid 10-digit mobile number.</p>}
        {check && checkPhone && (
          <div className="grid gap-3 border-t border-line pt-3 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="tnum font-semibold">{checkPhone}</span>
              {checkUser && checkUser.role === "CUSTOMER" ? <Link href={`/admin/customers/${checkUser.id}`} className="text-leaf-700 hover:underline">{checkUser.name ?? "Customer"}</Link> : <span className="text-ink-faint">no account with this number</span>}
              <RiskBadge score={check.score} advance={s.codRiskAdvanceScore} block={s.codRiskBlockScore} />
              <b>{check.blocked ? "COD not offered" : check.advanceRequired ? `Advance of ${rupees(check.advancePaise)} required` : "Full COD allowed"}</b>
            </p>
            <p className="text-xs text-ink-faint">
              Scored against {checkAddress ? <>their latest address ({checkAddress.line1}{checkAddress.line2 ? `, ${checkAddress.line2}` : ""}, {checkAddress.pincode})</> : "no address on file"}
              {checkAmount ? <> and an order of {rupees(checkAmount)}</> : null}.
            </p>
            {check.reasons.length === 0 ? <p className="text-ink-soft">No risk signals.</p> : (
              <ul className="grid gap-1">
                {check.reasons.map((r) => (
                  <li key={r.code} className="flex justify-between gap-3 rounded border border-line px-3 py-1.5">
                    <span>{r.label}</span><span className={`tnum font-semibold ${r.points < 0 ? "text-leaf-700" : ""}`}>{r.points > 0 ? "+" : ""}{r.points}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="tnum grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <dt className="text-ink-soft">Returned to origin (COD)</dt><dd>{check.history.rtoCount}</dd>
              <dt className="text-ink-soft">Cancelled before confirming</dt><dd>{check.history.cancelledUnconfirmed}</dd>
              <dt className="text-ink-soft">Never confirmed / advance unpaid</dt><dd>{check.history.expiredUnconfirmed}</dd>
              <dt className="text-ink-soft">Failed delivery attempts</dt><dd>{check.history.ndrCount}</dd>
              <dt className="text-ink-soft">Delivered orders</dt><dd>{check.history.deliveredCount}</dd>
              <dt className="text-ink-soft">Orders in last 24 h</dt><dd>{check.history.recentOrders}</dd>
              <dt className="text-ink-soft">Area RTO rate</dt><dd>{check.history.pincode?.shipped ? `${pct(check.history.pincode.rto / check.history.pincode.shipped)} of ${check.history.pincode.shipped}` : "—"}</dd>
            </dl>
            {checkUser && checkUser.role === "CUSTOMER" && (
              <div className="border-t border-line pt-3"><CodToggleForm id={checkUser.id} codDisabled={checkUser.codDisabled} compact /></div>
            )}
          </div>
        )}
      </section>

      <section className="card overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
          <h2 className="font-bold">Recent COD orders</h2>
          <nav className="flex gap-2 text-sm" aria-label="Filter orders">
            <Link href="/admin/cod-risk" className={`pill border px-3 py-1 ${!high ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`} aria-current={!high ? "page" : undefined}>All</Link>
            <Link href="/admin/cod-risk?risk=high" className={`pill border px-3 py-1 ${high ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`} aria-current={high ? "page" : undefined}>Risky ({s.codRiskAdvanceScore}+)</Link>
          </nav>
        </div>
        <table className="mt-3 w-full min-w-[760px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-5 py-2">Order</th><th>Customer</th><th>Status</th><th className="text-right">Total</th><th className="px-3">Advance</th><th>Score</th><th className="px-5">Reasons</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} className="align-top hover:bg-leaf-50">
                <td className="px-5 py-2.5"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link><span className="block whitespace-nowrap text-xs text-ink-faint">{dateTime(o.createdAt)}</span></td>
                <td className="whitespace-nowrap">{o.shipName}<span className="tnum block text-xs text-ink-faint">{o.shipPhone} · {o.shipPincode}</span></td>
                <td><span className="pill bg-leaf-100 text-leaf-800">{ORDER_STATUS_LABEL[o.status] ?? o.status}</span></td>
                <td className="tnum text-right">{rupees(o.totalPaise)}</td>
                <td className="tnum px-3 text-xs">{o.codAdvancePaise > 0 ? <>{rupees(o.codAdvancePaise)} {o.codAdvancePaid ? <span className="text-leaf-700">paid</span> : <span className="text-grain-700">due</span>}</> : "—"}</td>
                <td><RiskBadge score={o.riskScore} advance={s.codRiskAdvanceScore} block={s.codRiskBlockScore} /></td>
                <td className="min-w-[15rem] px-5 py-2.5 text-xs leading-snug text-ink-soft">{(() => { const f = parseFlags(o.riskFlags).map(flagLabel); return f.length ? <ul className="grid gap-0.5">{f.map((x) => <li key={x}>{x}</li>)}</ul> : "—"; })()}</td>
                <td className="row-actions px-4 py-2"><RowActions label={`order ${o.number}`} view={`/admin/orders/${o.id}`} /></td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={8} className="px-5 py-6 text-center text-ink-soft">{high ? "No risky COD orders yet." : "No scored COD orders yet. Orders placed from now on are scored at checkout."}</td></tr>}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card grid content-start gap-3 p-5">
          <h2 className="font-bold">Customers with COD turned off <span className="tnum text-ink-faint">({disabled.length})</span></h2>
          {disabled.length === 0 && <p className="text-sm text-ink-soft">None. Turn COD off for a customer from their page or with “Check a customer” above.</p>}
          <ul className="grid gap-3 text-sm">
            {disabled.map((u) => (
              <li key={u.id} className="grid gap-2 rounded-lg border border-line p-3">
                <p><Link href={`/admin/customers/${u.id}`} className="font-semibold text-leaf-700 hover:underline">{u.name ?? u.phone}</Link> <span className="tnum text-ink-faint">{u.phone}</span>
                  {u.blocked && <span className="pill ml-2 bg-red-100 text-red-800">Blocked</span>}</p>
                <p className="text-ink-soft">Reason: {u.codDisabledReason ?? "not recorded"}</p>
                <CodToggleForm id={u.id} codDisabled compact />
              </li>
            ))}
          </ul>
        </section>

        <section className="card grid content-start gap-3 p-5">
          <h2 className="font-bold">Areas with the most returns to origin</h2>
          <p className="text-xs text-ink-soft">By pincode prefix (first 3 digits), shipped orders in the last 12 months. An area adds to the score only with at least {RISK_RULES.pincodeMinSample} shipped orders: +10 at {pct(RISK_RULES.pincodeMediumRate)}, +20 at {pct(RISK_RULES.pincodeHighRate)}.</p>
          {pincodes.length === 0 ? <p className="text-sm text-ink-soft">No returns to origin in the last 12 months.</p> : (
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="py-2">Prefix</th><th className="text-right">Shipped</th><th className="text-right">RTO</th><th className="text-right">Rate</th></tr></thead>
              <tbody className="tnum divide-y divide-line">
                {pincodes.map((p) => (
                  <tr key={p.prefix}>
                    <td className="py-2 font-mono">{p.prefix}xxx</td>
                    <td className="text-right">{p.shipped}</td>
                    <td className="text-right">{p.rto}</td>
                    <td className={`text-right font-semibold ${p.enoughData && p.rate >= RISK_RULES.pincodeHighRate ? "text-red-700" : ""}`}>{pct(p.rate)}{!p.enoughData && <span className="font-normal text-ink-faint"> (few orders)</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
