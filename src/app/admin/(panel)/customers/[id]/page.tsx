import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { pointsBalance } from "@/lib/marketing/loyalty";
import { DIET_PREFS, KIDS_AGES, LANGUAGES, GENDERS, birthdayInput } from "@/lib/auth/profile";
import { pageGuard } from "../../guard";
import { COUNTED_ORDER } from "../query";
import { BlockForm, NoteForm, PointsForm, ProfileForm } from "./CustomerForms";
import { CodToggleForm } from "../../cod-risk/CodForms";
import { TierBadge } from "@/components/TierBadge";
import { TierForm } from "./TierForm";
import { TIER_LABEL, tierProgress } from "@/lib/marketing/loyaltyTiers";
import { getSettings } from "@/lib/core/settings";
import { CustomerWalletCard } from "./CustomerWalletCard";
import { checkDeletion } from "@/lib/core/privacy";
import { blockText, DATA_REQUEST_STATUSES, DATA_REQUEST_TYPES, type DataRequestStatus, type DataRequestType } from "@/lib/core/privacyRules";
import { DeleteNowForm, RecordRequestForm } from "../privacy/PrivacyAdminForms";

export const metadata = { title: "Customer" };

const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
const dateTime = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const labels = (csv: string, map: Record<string, string>) => csv.split(",").filter(Boolean).map((k) => map[k] ?? k).join(", ") || "—";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="label">{label}</dt><dd className="text-sm">{children}</dd></div>;
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="card p-4"><p className="text-xs uppercase text-ink-soft">{label}</p><p className="tnum mt-1 text-xl font-bold">{value}</p></div>;
}

export default async function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const staff = await pageGuard("customers");
  const { id } = await params;
  const c = await db.user.findUnique({
    where: { id },
    include: {
      referredBy: { select: { id: true, name: true, phone: true, role: true } },
      _count: { select: { referrals: true } },
      addresses: { orderBy: { isDefault: "desc" } },
      business: { select: { id: true, businessName: true, status: true } },
      membership: { select: { role: true, business: { select: { id: true, businessName: true, status: true } } } },
    },
  });
  if (!c || c.role !== "CUSTOMER") notFound();

  const phones = [c.phone, c.altPhone].filter((p): p is string => !!p);
  const [orders, stats, balance, ledger, subs, reviews, messages, messageCount] = await Promise.all([
    db.order.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, number: true, createdAt: true, status: true, channel: true, paymentMethod: true, totalPaise: true, _count: { select: { items: true } } } }),
    db.order.aggregate({ where: { userId: id, ...COUNTED_ORDER }, _sum: { totalPaise: true }, _count: { _all: true }, _max: { createdAt: true } }),
    pointsBalance(id),
    db.loyaltyEntry.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.subscription.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, include: { items: { include: { variant: { select: { label: true, product: { select: { name: true } } } } } } } }),
    db.review.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20, include: { product: { select: { name: true, slug: true } } } }),
    db.notification.findMany({ where: { to: { in: phones } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.notification.count({ where: { to: { in: phones } } }),
  ]);
  const tierInfo = await tierProgress(id, await getSettings());
  const [privacyRequests, deletion] = await Promise.all([
    db.dataRequest.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    c.deletedAt ? null : checkDeletion(id),
  ]);
  const isAdmin = staff.role === "ADMIN";
  const legacy = await db.legacyOrder.findMany({ where: { userId: id }, orderBy: { placedAt: "desc" }, take: 100 });
  const broadcasts = await db.campaignRecipient.findMany({
    where: { userId: id, status: { in: ["SENT", "FAILED", "SKIPPED"] } },
    orderBy: { campaign: { createdAt: "desc" } },
    take: 10,
    select: { id: true, status: true, error: true, sentAt: true, orderedAfter: true, campaign: { select: { id: true, name: true, channel: true, startedAt: true } } },
  });
  const orderCount = stats._count._all;
  const ltv = stats._sum.totalPaise ?? 0;
  const business = c.business ?? c.membership?.business ?? null;
  const activeSubs = subs.filter((s) => s.status === "ACTIVE" || s.status === "PAYMENT_ISSUE").length;

  return (
    <div className="grid gap-6">
      <div>
        <Link href="/admin/customers" className="text-sm text-ink-soft hover:underline">← Customers</Link>
        <h1 className="flex flex-wrap items-center gap-2 page-title">
          {c.deletedAt ? "Deleted account" : c.name ?? "Unnamed customer"}
          {c.deletedAt && <span className="pill bg-line text-ink-soft">Deleted {date(c.deletedAt)}</span>}
          <TierBadge tier={c.loyaltyTier} />
          {c.blocked && <span className="pill bg-red-100 text-red-800">Blocked</span>}
          {c.codDisabled && <span className="pill bg-grain-100 text-grain-700">COD off</span>}
          {orderCount > 1 && <span className="pill bg-grain-100 text-grain-700">Repeat</span>}
        </h1>
        <p className="text-sm text-ink-soft">{!c.deletedAt && <><span className="tnum">{c.phone}</span>{c.email && <> · {c.email}</>} · </>}joined {date(c.createdAt)}</p>
      </div>

      {c.deletedAt && (
        <div className="card border-l-4 border-l-ink-soft bg-leaf-50 p-4 text-sm" role="status">
          <p className="font-bold">This customer deleted their account on {date(c.deletedAt)}</p>
          <p>Their profile, addresses, wishlist, cart, alerts and review photos were removed and their number was freed. Orders and invoices below are kept as issued for tax records. Don&apos;t contact them using the order details, and don&apos;t re-enter their data here.</p>
        </div>
      )}

      {c.blocked && (
        <div className="card border-l-4 border-l-red-600 bg-red-50 p-4 text-sm text-red-900" role="alert">
          <p className="font-bold">This customer is blocked</p>
          <p>They can&apos;t log in or place orders. Reason: {c.blockedReason ?? "not recorded"}</p>
          {activeSubs > 0 && <p className="mt-1">They still have {activeSubs} active subscription{activeSubs > 1 ? "s" : ""}. Cancel {activeSubs > 1 ? "them" : "it"} below if renewals should stop too.</p>}
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Order stats">
        <Stat label="Orders" value={orderCount} />
        <Stat label="Lifetime value" value={rupees(ltv)} />
        <Stat label="Average order" value={orderCount ? rupees(Math.round(ltv / orderCount)) : "—"} />
        <Stat label="Last order" value={<span className="text-base">{date(stats._max.createdAt)}</span>} />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="card grid content-start gap-4 p-5">
          <h2 className="font-bold">Profile</h2>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Field label="Mobile"><span className="tnum">{c.deletedAt ? "—" : c.phone}</span>{c.altPhone && <span className="block text-xs text-ink-faint">Alternate: <span className="tnum">{c.altPhone}</span></span>}</Field>
            <Field label="Birthday">{c.birthday ? birthdayInput(c.birthday).split("-").reverse().join("/") : "—"}</Field>
            <Field label="Language">{c.language ? LANGUAGES[c.language as keyof typeof LANGUAGES] ?? c.language : "—"}</Field>
            <Field label="Gender">{c.gender ? GENDERS[c.gender as keyof typeof GENDERS] ?? c.gender : "—"}</Field>
            <Field label="Diet preferences">{labels(c.dietPrefs, DIET_PREFS)}</Field>
            <Field label="Kids' ages">{labels(c.kidsAges, KIDS_AGES)}</Field>
            <Field label="Referral code">{c.referralCode ? <span className="tnum">{c.referralCode}</span> : "—"}{c._count.referrals > 0 && <span className="block text-xs text-ink-faint">Referred {c._count.referrals} customer{c._count.referrals > 1 ? "s" : ""}</span>}</Field>
            <Field label="Referred by">
              {c.referredBy ? (
                c.referredBy.role === "CUSTOMER"
                  ? <Link href={`/admin/customers/${c.referredBy.id}`} className="text-leaf-700 hover:underline">{c.referredBy.name ?? c.referredBy.phone}</Link>
                  : c.referredBy.name ?? c.referredBy.phone
              ) : "—"}
            </Field>
            <Field label="Marketing messages">{c.marketingOptOut ? <span className="pill bg-grain-100 text-grain-700">Opted out</span> : "Subscribed"}</Field>
            <Field label="Business account">
              {business ? (
                <Link href={`/admin/b2b/${business.id}`} className="text-leaf-700 hover:underline">{business.businessName}</Link>
              ) : "—"}
              {business && <span className="block text-xs text-ink-faint">{c.business ? "Owner" : `Member (${c.membership?.role.toLowerCase()})`} · {business.status.toLowerCase()}</span>}
            </Field>
          </dl>
          {!c.deletedAt && (
            <div className="border-t border-line pt-4">
              <h3 className="mb-2 text-sm font-bold">Edit name and email</h3>
              <ProfileForm id={c.id} name={c.name ?? ""} email={c.email ?? ""} />
            </div>
          )}
        </section>

        <div className="grid content-start gap-6">
          {!c.deletedAt && <>
          <section className="card p-5"><NoteForm id={c.id} note={c.adminNote ?? ""} /></section>
          <section id="block" className="card grid scroll-mt-24 gap-3 p-5">
            <h2 className="font-bold">{c.blocked ? "Unblock customer" : "Block customer"}</h2>
            <BlockForm id={c.id} blocked={c.blocked} />
          </section>
          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">Cash on delivery: {c.codDisabled ? "off" : "on"}</h2>
            {c.codDisabled && <p className="text-sm text-ink-soft">Reason: {c.codDisabledReason ?? "not recorded"}</p>}
            <CodToggleForm id={c.id} codDisabled={c.codDisabled} />
            <Link href={`/admin/cod-risk?phone=${c.phone}`} className="text-xs text-leaf-700 hover:underline">See this customer&apos;s COD risk score →</Link>
          </section>
          </>}
          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">Addresses</h2>
            {c.addresses.length === 0 && <p className="text-sm text-ink-soft">No saved addresses.</p>}
            <ul className="grid gap-3 text-sm">
              {c.addresses.map((a) => (
                <li key={a.id} className="rounded-lg border border-line p-3">
                  <p className="font-semibold">{a.name}{a.isDefault && <span className="pill ml-2 bg-leaf-100 text-leaf-800">Default</span>}</p>
                  <p>{a.line1}{a.line2 && `, ${a.line2}`}</p>
                  <p>{a.city}, {a.state} <span className="tnum">{a.pincode}</span></p>
                  <p className="tnum text-ink-soft">{a.phone}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <section className="card overflow-x-auto">
        <h2 className="px-5 pt-5 font-bold">Orders{orders.length === 50 && <span className="ml-2 text-sm font-normal text-ink-faint">(latest 50)</span>}</h2>
        <table className="mt-3 w-full min-w-[640px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-5 py-2">Order</th><th>Date</th><th>Items</th><th>Payment</th><th>Status</th><th className="px-5 text-right">Total</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-leaf-50">
                <td className="px-5 py-2.5"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link>{o.channel === "B2B" && <span className="pill ml-2 bg-grain-100 text-grain-700">B2B</span>}</td>
                <td>{dateTime(o.createdAt)}</td>
                <td className="tnum">{o._count.items}</td>
                <td>{o.paymentMethod === "COD" ? "COD" : o.paymentMethod === "ONLINE" ? "Online" : o.paymentMethod.replace("_", " ").toLowerCase()}</td>
                <td><span className="pill bg-leaf-100 text-leaf-800">{ORDER_STATUS_LABEL[o.status] ?? o.status}</span></td>
                <td className="tnum px-5 text-right font-semibold">{rupees(o.totalPaise)}</td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={6} className="px-5 py-6 text-center text-ink-soft">No orders yet.</td></tr>}
          </tbody>
        </table>
        {legacy.length > 0 && (
          <>
            <h3 className="px-5 pt-4 text-sm font-bold">From the old store <span className="font-normal text-ink-faint">(imported; no invoice or stock here)</span></h3>
            <table className="mt-2 w-full min-w-[640px] text-sm">
              <tbody className="divide-y divide-line">
                {legacy.map((o) => (
                  <tr key={o.id}>
                    <td className="px-5 py-2.5 font-semibold">{o.number}</td>
                    <td>{dateTime(o.placedAt)}</td>
                    <td className="max-w-[22rem] truncate text-ink-soft" title={o.items}>{o.items || "–"}</td>
                    <td>{o.status ?? ""}</td>
                    <td className="tnum px-5 text-right font-semibold">{rupees(o.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <CustomerWalletCard userId={c.id} canAdjust={["ADMIN", "MANAGER"].includes(staff.role)} />

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="card grid content-start gap-4 p-5">
          <h2 className="font-bold">Club points <span className="tnum ml-1 text-leaf-700">{balance}</span></h2>
          <div className="grid gap-2 rounded-lg border border-line p-3 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Loyalty tier</span> <TierBadge tier={c.loyaltyTier} />
              <span className="text-ink-soft">· 12-month spend <b className="tnum text-ink">{rupees(tierInfo.spendPaise)}</b></span>
            </p>
            <p className="text-xs text-ink-soft">
              {tierInfo.next ? <>{rupees(tierInfo.needPaise)} more to reach {TIER_LABEL[tierInfo.next]}.</> : "Top tier."}
              {c.tierUpdatedAt && <> Tier last changed {date(c.tierUpdatedAt)}.</>}
              {" "}Recalculated on delivery, on refund and every night.
            </p>
            <TierForm id={c.id} />
          </div>
          <PointsForm id={c.id} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <caption className="sr-only">Points history</caption>
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="py-2">Date</th><th>Type</th><th>Note</th><th className="text-right">Points</th></tr></thead>
              <tbody className="divide-y divide-line">
                {ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-2 whitespace-nowrap">{date(e.createdAt)}</td>
                    <td className="pr-2 text-xs">{e.type.toLowerCase()}</td>
                    <td className="pr-2 text-ink-soft">{e.note ?? "—"}{e.expiresAt && e.points > 0 && <span className="block text-xs text-ink-faint">{e.expired ? "Expired" : "Expires"} {date(e.expiresAt)}</span>}</td>
                    <td className={`tnum text-right font-semibold ${e.points < 0 ? "text-red-700" : "text-leaf-700"}`}>{e.points > 0 ? "+" : ""}{e.points}</td>
                  </tr>
                ))}
                {ledger.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-ink-soft">No points activity yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card grid content-start gap-3 p-5">
          <h2 className="font-bold">Subscriptions</h2>
          {subs.length === 0 && <p className="text-sm text-ink-soft">No subscriptions.</p>}
          <ul className="grid gap-3 text-sm">
            {subs.map((s) => (
              <li key={s.id} className="rounded-lg border border-line p-3">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  Every {s.frequencyDays} days · {s.discountPct}% off
                  <span className={`pill ${s.status === "ACTIVE" ? "bg-leaf-100 text-leaf-800" : s.status === "CANCELLED" ? "bg-line text-ink-soft" : "bg-grain-100 text-grain-700"}`}>{s.status.replace("_", " ").toLowerCase()}</span>
                </p>
                <p className="text-ink-soft">{s.items.map((i) => `${i.variant.product.name} (${i.variant.label}) × ${i.qty}`).join(", ")}</p>
                <p className="text-xs text-ink-faint">{s.status === "CANCELLED" ? `Cancelled ${date(s.cancelledAt)}${s.cancelReason ? ` · ${s.cancelReason}` : ""}` : `Next: ${date(s.nextRunAt)}`}</p>
              </li>
            ))}
          </ul>
          {subs.length > 0 && <Link href="/admin/subscriptions" className="text-sm text-leaf-700 hover:underline">Manage on the Subscriptions page →</Link>}
        </section>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="card grid content-start gap-3 p-5">
          <h2 className="font-bold">Reviews</h2>
          {reviews.length === 0 && <p className="text-sm text-ink-soft">No reviews written.</p>}
          <ul className="grid gap-3 text-sm">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-lg border border-line p-3">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={`/p/${r.product.slug}`} className="font-semibold text-leaf-700 hover:underline">{r.product.name}</Link>
                  <span className="tnum" aria-label={`${r.rating} out of 5 stars`}>{"★".repeat(r.rating)}{"☆".repeat(Math.max(0, 5 - r.rating))}</span>
                  {!r.approved && <span className="pill bg-grain-100 text-grain-700">Awaiting approval</span>}
                </p>
                {r.title && <p className="font-semibold">{r.title}</p>}
                <p className="line-clamp-3 text-ink-soft">{r.body}</p>
                <p className="text-xs text-ink-faint">{date(r.createdAt)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="card grid content-start gap-3 p-5">
          <h2 className="font-bold">Messages sent</h2>
          {messages.length === 0 && <p className="text-sm text-ink-soft">No messages sent to {phones.join(" or ")}.</p>}
          <ul className="grid gap-2 text-sm">
            {messages.map((m) => (
              <li key={m.id} className="rounded-lg border border-line p-3">
                <p className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                  <span className="pill bg-leaf-100 text-leaf-800">{m.channel}</span>
                  <span>{m.template}</span>
                  <span>· {dateTime(m.createdAt)}</span>
                  {m.status === "FAILED" && <span className="pill bg-red-100 text-red-800">Failed</span>}
                </p>
                <details className="mt-1">
                  <summary className="cursor-pointer truncate">{m.body}</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words text-ink-soft">{m.body}</p>
                </details>
              </li>
            ))}
          </ul>
          {messageCount > messages.length && (
            <Link href={`/admin/notifications?q=${encodeURIComponent(c.phone)}`} className="text-sm text-leaf-700 hover:underline">See all {messageCount} messages →</Link>
          )}
        </section>
      </div>

      <section className="card grid content-start gap-4 p-5" aria-labelledby="privacy-h" id="privacy">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="privacy-h" className="font-bold">Privacy requests</h2>
          <Link href="/admin/customers/privacy" className="text-sm text-leaf-700 hover:underline">All privacy requests →</Link>
        </div>
        {privacyRequests.length === 0 && <p className="text-sm text-ink-soft">No privacy requests.</p>}
        {privacyRequests.length > 0 && (
          <ul className="grid gap-2 text-sm">
            {privacyRequests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
                <b className="tnum">{r.number}</b>
                <span>{DATA_REQUEST_TYPES[r.type as DataRequestType] ?? r.type}</span>
                <span className="pill bg-leaf-100 text-leaf-800">{DATA_REQUEST_STATUSES[r.status as DataRequestStatus] ?? r.status}</span>
                <span className="text-xs text-ink-faint">{dateTime(r.createdAt)}{r.scheduledFor && r.status === "SCHEDULED" && ` · deletes ${date(r.scheduledFor)}`}</span>
                {r.resolution && <span className="w-full text-xs text-ink-soft">{r.resolution}</span>}
              </li>
            ))}
          </ul>
        )}
        {!c.deletedAt && (
          <div className="grid gap-6 border-t border-line pt-4 lg:grid-cols-2">
            <div className="grid content-start gap-3">
              <h3 className="text-sm font-bold">Record a request from this customer</h3>
              <RecordRequestForm userId={c.id} types={(Object.entries(DATA_REQUEST_TYPES) as [string, string][]).filter(([k]) => k !== "DELETION")} />
              {isAdmin && (
                <form action="/api/admin/privacy/export" method="post" className="grid gap-1">
                  <input type="hidden" name="userId" value={c.id} />
                  <button className="btn-ghost justify-self-start py-1.5 text-sm">Download this customer&apos;s data (JSON)</button>
                  <span className="text-xs text-ink-soft">Same file the customer gets from their account. Check who is asking first; send it only to the customer&apos;s own number or email. Logged.</span>
                </form>
              )}
            </div>
            <div className="grid content-start gap-2">
              <h3 className="text-sm font-bold">Delete account now</h3>
              {deletion && deletion.blocks.filter((b) => b.code !== "WALLET").length > 0 ? (
                <ul className="grid list-disc gap-1 pl-5 text-sm text-red-800">
                  {deletion.blocks.map((b) => <li key={b.code}>{blockText(b)}</li>)}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">Nothing open. Deleting anonymises the account straight away (no waiting period), keeps orders and invoices, cancels {deletion?.pointsBalance ?? 0} points and frees the number. It can&apos;t be undone.</p>
              )}
              {isAdmin
                ? deletion && deletion.blocks.filter((b) => b.code !== "WALLET").length === 0 && <DeleteNowForm userId={c.id} walletText={deletion.facts.walletPaise > 0 ? rupees(deletion.facts.walletPaise) : null} />
                : <p className="text-xs text-ink-soft">Only an admin can delete an account.</p>}
            </div>
          </div>
        )}
      </section>

      <section className="card grid content-start gap-3 p-5" aria-labelledby="bc-h">
        <h2 id="bc-h" className="font-bold">Broadcasts received</h2>
        {broadcasts.length === 0 && <p className="text-sm text-ink-soft">No broadcasts sent to this customer.</p>}
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {broadcasts.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
              <span>
                <Link href={`/admin/campaigns/${b.campaign.id}`} className="font-semibold text-leaf-700 hover:underline">{b.campaign.name}</Link>
                <span className="block text-xs text-ink-faint">{b.campaign.channel === "SMS" ? "SMS" : "WhatsApp"} · {date(b.sentAt ?? b.campaign.startedAt)}{b.error && ` · ${b.error}`}</span>
              </span>
              <span className="flex gap-1">
                <span className={`pill ${b.status === "SENT" ? "bg-leaf-100 text-leaf-800" : b.status === "FAILED" ? "bg-red-100 text-red-800" : "bg-grain-100 text-grain-700"}`}>{b.status.toLowerCase()}</span>
                {b.orderedAfter && <span className="pill bg-leaf-100 text-leaf-800">Ordered after</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
