import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { validateGstin } from "@/lib/finance/gstin";
import { GST_PORTAL_SEARCH, gstStatusLabel, lookupConfigured, nameMatches } from "@/lib/finance/gstinLookup";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { B2B_PAYMENT_LABEL, BUSINESS_STATUS_LABEL, TIERS, creditPosition, orderBalance } from "@/lib/b2b/b2b";
import { recheckBusinessGstin, reviewBusiness, updateBusinessTerms } from "../../../actions";
import { pageGuard } from "../../guard";
import { DeleteButton } from "../../DeleteButton";
import { deleteBusinessAccount } from "../../../deleteActions";
import { canDecideB2B } from "@/lib/orders/refundLimits";
import { paymentStatusLabel } from "@/lib/orders/paymentStatus";

export default async function BusinessDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ gst?: string; gstmsg?: string }> }) {
  const me = await pageGuard("b2b");
  const canDecide = canDecideB2B(me.role);
  const { id } = await params;
  const sp = await searchParams;
  const b = await db.businessAccount.findUnique({
    where: { id },
    include: { user: true, members: { include: { user: true } }, orders: { orderBy: { createdAt: "desc" }, take: 50, include: { creditNotes: { select: { totalPaise: true } } } }, quotes: { orderBy: { createdAt: "desc" }, take: 10 } },
  });
  if (!b) notFound();
  const pos = await creditPosition(b);
  const g = validateGstin(b.gstin);
  const now = new Date();
  const tierOptions = Object.entries(TIERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/b2b" className="text-sm text-ink-soft hover:underline">← Business accounts</Link>
          <h1 className="page-title">{b.businessName}</h1>
          <p className="text-sm text-ink-soft">Applied {b.createdAt.toLocaleDateString("en-IN")}{b.approvedAt ? ` · approved ${b.approvedAt.toLocaleDateString("en-IN")} by ${b.approvedBy}` : ""}</p>
        </div>
        <span className="pill bg-leaf-100 px-3 py-1 text-sm text-leaf-800">{BUSINESS_STATUS_LABEL[b.status]}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <section className="card grid gap-3 p-5 text-sm sm:grid-cols-2">
            <div><span className="label">GSTIN</span><p className="font-mono">{b.gstin}</p>
              <p className={`text-xs ${g.ok ? "text-leaf-700" : "text-red-700"}`}>{g.ok ? `Format and check digit OK · ${g.state} · PAN ${g.pan}` : g.error}</p>
              {(() => {
                // Live GST portal result (saved at sign-up or by "Check on GST portal").
                const found = Boolean(b.gstLegalName);
                const notFound = b.gstStatus === "NOT_FOUND";
                const active = b.gstStatus === "ACT";
                const matches = found && nameMatches(b.businessName, { legalName: b.gstLegalName!, tradeName: b.gstTradeName });
                return (
                  <div className="mt-2 grid gap-1 rounded-xl bg-leaf-50/60 p-2.5 text-xs">
                    <p className="font-bold text-ink">GST portal</p>
                    {found && (
                      <>
                        <p>Legal name: <b>{b.gstLegalName}</b>{b.gstTradeName ? <> · Trade name: <b>{b.gstTradeName}</b></> : null}</p>
                        <p className={active ? "text-leaf-700" : "text-red-700"}>Status: {gstStatusLabel(b.gstStatus)}{!active && " — don't approve until this is active"}</p>
                        <p className={matches ? "text-leaf-700" : "text-amber-700"}>{matches ? "✓ Matches the business name entered" : `⚠ Doesn't match the business name entered ("${b.businessName}"). Check before approving.`}</p>
                      </>
                    )}
                    {notFound && <p className="text-red-700">The GST portal has no record of this GSTIN.</p>}
                    {!found && !notFound && <p className="text-ink-soft">Not checked yet.</p>}
                    {b.gstCheckedAt && <p className="text-ink-faint">Checked {b.gstCheckedAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>}
                    {sp.gst === "off" && <p className="text-amber-700">Live lookup is not set up yet (needs the Masters India keys). Search the GSTIN on the GST portal by hand.</p>}
                    {sp.gst === "error" && <p className="text-amber-700">The GST lookup service did not answer{sp.gstmsg ? `: ${sp.gstmsg}` : ""}. Try again later or search by hand.</p>}
                    <div className="mt-1 flex flex-wrap gap-2">
                      {lookupConfigured() && (
                        <form action={recheckBusinessGstin}><input type="hidden" name="id" value={b.id} /><button className="btn-ghost !px-3 !py-1 text-xs">Check on GST portal</button></form>
                      )}
                      <a href={GST_PORTAL_SEARCH} target="_blank" rel="noreferrer" className="btn-ghost !px-3 !py-1 text-xs">Search by hand ↗</a>
                    </div>
                    {!lookupConfigured() && <p className="text-ink-faint">Live lookup is off: add the Masters India keys to switch it on. Until then, confirm the name on the GST portal before approving.</p>}
                  </div>
                );
              })()}</div>
            <div><span className="label">FSSAI licence</span><p className="font-mono">{b.fssaiNo ?? "—"}</p></div>
            <div><span className="label">Contact</span><p>{b.contactName}<br /><span className="tnum">{b.user.phone}</span> · {b.email}</p></div>
            <div><span className="label">Address</span><p>{b.line1}{b.line2 ? `, ${b.line2}` : ""}<br />{b.city}, {b.state} {b.pincode}</p></div>
            <div><span className="label">Applied as</span><p>{TIERS[b.tier as keyof typeof TIERS]?.label}</p></div>
            {b.statusNote && <div><span className="label">Status note</span><p>{b.statusNote}</p></div>}
            <div className="sm:col-span-2"><span className="label">Team</span>
              <p>{b.contactName} (owner){b.members.map((m) => `, ${m.user.name ?? m.user.phone} (${m.role.toLowerCase()}, ${m.user.phone})`).join("")}</p></div>
          </section>

          <section className="card overflow-x-auto">
            <h2 className="border-b border-line px-5 py-3 font-bold">Orders & payments</h2>
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Order</th><th>Date</th><th>Status</th><th>Payment</th><th>Due</th><th className="text-right">Total</th><th className="px-5 text-right">Balance</th></tr></thead>
              <tbody className="divide-y divide-line">
                {b.orders.map((o) => {
                  const bal = ["CANCELLED", "REFUNDED"].includes(o.status) ? 0 : orderBalance(o);
                  return (
                    <tr key={o.id}>
                      <td className="px-5 py-2.5"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link></td>
                      <td>{o.createdAt.toLocaleDateString("en-IN")}</td>
                      <td>{ORDER_STATUS_LABEL[o.status]}</td>
                      <td className="text-xs">{B2B_PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod} · {paymentStatusLabel(o.paymentStatus)}</td>
                      <td className={o.dueDate && o.dueDate < now && bal > 0 ? "font-semibold text-red-700" : ""}>{o.dueDate?.toLocaleDateString("en-IN") ?? "—"}</td>
                      <td className="tnum text-right">{rupees(o.totalPaise)}</td>
                      <td className="tnum px-5 text-right">{bal > 0 ? rupees(bal) : "—"}</td>
                    </tr>
                  );
                })}
                {b.orders.length === 0 && <tr><td colSpan={7} className="px-5 py-6 text-center text-ink-soft">No orders yet.</td></tr>}
              </tbody>
            </table>
            <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">Record payments from each order’s page.</p>
          </section>
        </div>

        <div className="grid content-start gap-6">
          {b.status === "PENDING" || b.status === "REJECTED" ? (
            <section className="card grid gap-4 p-5">
              <h2 className="font-bold">Review application</h2>
              {!canDecide ? <p className="text-sm text-ink-soft">Business accounts are approved by sales or a manager.</p> : <>
              <form action={reviewBusiness} className="grid gap-3">
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="decision" value="approve" />
                <div><label className="label" htmlFor="ap-tier">Price tier</label><select id="ap-tier" name="tier" defaultValue={b.tier} className="input">{tierOptions}</select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label" htmlFor="ap-cl">Credit limit ₹</label><input id="ap-cl" name="creditLimit" type="number" min={0} defaultValue={0} className="input tnum" /></div>
                  <div><label className="label" htmlFor="ap-cd">Credit days</label><input id="ap-cd" name="creditDays" type="number" min={0} max={90} defaultValue={0} className="input tnum" /></div>
                </div>
                <p className="text-xs text-ink-faint">Leave credit at 0 for prepaid-only accounts.</p>
                <input name="note" className="input" placeholder="Note (optional)" aria-label="Note" />
                <button className="btn-primary">Approve account</button>
              </form>
              <form action={reviewBusiness} className="grid gap-2 border-t border-line pt-4">
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="decision" value="reject" />
                <input name="note" className="input" placeholder="Reason, e.g. GSTIN name doesn't match" aria-label="Reason for rejecting" required />
                <button className="btn-ghost text-red-700">Reject</button>
              </form>
              </>}
            </section>
          ) : (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">Terms</h2>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <div><span className="label">Outstanding</span><b className="tnum">{rupees(pos.outstandingPaise)}</b></div>
                <div><span className="label">Overdue</span><b className={`tnum ${pos.overduePaise ? "text-red-700" : ""}`}>{rupees(pos.overduePaise)}</b></div>
                <div><span className="label">Available</span><b className="tnum">{rupees(pos.availablePaise)}</b></div>
              </div>
              <form action={updateBusinessTerms} className="grid gap-3 border-t border-line pt-3">
                <input type="hidden" name="id" value={b.id} />
                <div><label className="label" htmlFor="t-tier">Price tier</label><select id="t-tier" name="tier" defaultValue={b.tier} className="input">{tierOptions}</select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label" htmlFor="t-cl">Credit limit ₹</label><input id="t-cl" name="creditLimit" type="number" min={0} defaultValue={b.creditLimitPaise / 100} className="input tnum" /></div>
                  <div><label className="label" htmlFor="t-cd">Credit days</label><input id="t-cd" name="creditDays" type="number" min={0} max={90} defaultValue={b.creditDays} className="input tnum" /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label" htmlFor="t-scn">Sales contact name</label><input id="t-scn" name="salesContactName" defaultValue={b.salesContactName ?? ""} maxLength={60} className="input" /></div>
                  <div><label className="label" htmlFor="t-scp">Sales contact mobile</label><input id="t-scp" name="salesContactPhone" type="tel" inputMode="numeric" defaultValue={b.salesContactPhone ?? ""} className="input tnum" /></div>
                </div>
                <p className="-mt-2 text-xs text-ink-soft">Shown to this business in their portal with WhatsApp and call buttons. Leave empty to show the store’s main number.</p>
                <div><label className="label" htmlFor="t-sn">Internal sales notes</label><textarea id="t-sn" name="salesNotes" defaultValue={b.salesNotes ?? ""} className="input min-h-16" /></div>
                <button className="btn-primary">Save terms</button>
              </form>
              {canDecide && <form action={reviewBusiness} className="grid gap-2 border-t border-line pt-3">
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="decision" value={b.status === "SUSPENDED" ? "reactivate" : "suspend"} />
                {b.status !== "SUSPENDED" && <input name="note" className="input" placeholder="Reason (shown to the buyer)" aria-label="Reason for suspending" />}
                <button className={b.status === "SUSPENDED" ? "btn-primary" : "btn-ghost text-red-700"}>{b.status === "SUSPENDED" ? "Reactivate account" : "Suspend ordering"}</button>
              </form>}
            </section>
          )}
          {b.quotes.length > 0 && (
            <section className="card grid gap-2 p-5 text-sm">
              <h2 className="font-bold">Recent quotes</h2>
              {b.quotes.map((q) => <Link key={q.id} href={`/admin/b2b/quotes/${q.id}`} className="flex justify-between hover:underline"><span>{q.number}</span><span className="text-ink-soft">{q.status.toLowerCase()}</span></Link>)}
            </section>
          )}
          {canDecide && (
            <section className="card grid gap-2 p-5">
              <h2 className="font-bold">Delete account</h2>
              <DeleteButton action={deleteBusinessAccount} id={b.id} label="Delete business account" confirm={`Delete the business account ${b.businessName}? The person can still sign in as a normal customer. This can't be undone.`} hint="Only an account with no orders, quotes or payments can be deleted, e.g. a rejected application. Otherwise suspend it." />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
