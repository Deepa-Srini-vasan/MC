import { istDate, todayIst } from "@/lib/inventory/purchasing";
import { orderBalance } from "@/lib/b2b/b2b";
import { existsSync } from "node:fs";
import path from "node:path";
import { PRIORITY_ORDER } from "@/lib/orders/orderTags";
import { PriorityMark } from "./orders/TagPills";
import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL, expireStaleOrders } from "@/lib/orders/orders";
import { pageGuard } from "./guard";
import { ROLE_ACCESS, currentUser } from "@/lib/auth/auth";
import { redirect } from "next/navigation";
import { adminAlerts } from "./alerts";
import { Icon } from "./icons";
import { SalesChart } from "./SalesChart";
import { ADMIN_ART, Art } from "./Art";
import { ALERT_ART, Art3D } from "./dashIcons";

const NEAR_EXPIRY_DAYS = 45;
const DAY = 86400000;

// Unpaid and unconfirmed COD orders are not sales yet.
const COUNTED = { status: { notIn: ["CANCELLED", "PENDING_PAYMENT", "COD_CONFIRM", "RTO", "REFUNDED"] } };

const TONES = {
  lilac: { card: "!bg-gradient-to-br !from-[#f1f9ea] !to-[#dcefcd]", icon: "bg-gradient-to-b from-[#6cc84a] to-[#2f9a17] text-white" },
  peach: { card: "!bg-gradient-to-br !from-[#fff5ec] !to-[#ffe6d6]", icon: "bg-gradient-to-b from-[#ffb27a] to-[#f2884a] text-white" },
  mint: { card: "!bg-gradient-to-br !from-[#f3fbf3] !to-[#e3f4e5]", icon: "bg-gradient-to-b from-[#8fdc8a] to-[#4fb560] text-white" },
  butter: { card: "!bg-gradient-to-br !from-[#fffaea] !to-[#fff0c4]", icon: "bg-gradient-to-b from-[#ffd65c] to-[#f2b425] text-white" },
} as const;
const PILL: Record<string, string> = {
  peach: "bg-[#ffe6d8] text-[#d9672f]",
  lilac: "bg-[#e2f2d8] text-[#1b7a05]",
  mint: "bg-[#def5e1] text-[#2f8a45]",
  butter: "bg-[#def5e1] text-[#2f8a45]",
};

/** % change, or null when there's nothing to compare with. */
const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

function Trend({ pct }: { pct: number | null }) {
  if (pct === null || pct === 0) {
    return <span className="tnum inline-flex items-center rounded-full bg-[#efedf2] px-2.5 py-1 text-xs font-extrabold text-[#6b6478]">– 0%</span>;
  }
  const up = pct > 0;
  return (
    <span className={`tnum inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-extrabold ${up ? "bg-[#dcf5e1] text-[#22924a]" : "bg-[#fde3e0] text-[#cf4a3c]"}`}>
      <Icon name={up ? "up" : "down"} className="h-3.5 w-3.5" strokeWidth={3} />{Math.abs(pct)}%
    </span>
  );
}

/** A dedicated client icon from public/brand/admin/icons when saved, else the closest one we have. */
function dashArt(name: string, fallback: string) {
  return existsSync(path.join(process.cwd(), "public/brand/admin/icons", `${name}.webp`)) ? name : fallback;
}

function greeting(d: Date) {
  const h = Number(d.toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  // Delivery riders have no overview: they land on their own deliveries.
  const who = await currentUser();
  if (who?.role === "DELIVERY" && !who.mustChangePassword) redirect("/admin/local-deliveries");
  const me = await pageGuard("dashboard");
  const can = (area: string) => ROLE_ACCESS[me.role]?.includes(area) ?? false;
  const range = (await searchParams).range === "month" ? "month" : "week";
  // Housekeeping only: never let it take the dashboard down.
  await expireStaleOrders().catch((e) => console.error("expireStaleOrders failed", e));

  const now = new Date();
  // Day and month boundaries in India time, whatever time zone the server runs in.
  const todayKey = todayIst();
  const startOfDay = istDate(todayKey)!;
  const startOfMonth = istDate(`${todayKey.slice(0, 7)}-01`)!;
  // Same days of last month, so the comparison is fair early in the month.
  const [y, m] = todayKey.split("-").map(Number);
  const startOfLastMonth = istDate(m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`)!;
  const sameDayLastMonth = new Date(startOfLastMonth.getTime() + (now.getTime() - startOfMonth.getTime()));
  const chartDays = range === "month" ? 30 : 7;
  const chartFrom = new Date(startOfDay.getTime() - (chartDays - 1) * DAY);

  const [today, month, lastMonth, custNow, custBefore, byStatusMonth, chartOrders, variants, nearExpiry, recent, alerts, b2bPending, quotesRequested, overdueCredit, newLeads] = await Promise.all([
    db.order.aggregate({ where: { ...COUNTED, createdAt: { gte: startOfDay } }, _sum: { totalPaise: true }, _count: true }),
    db.order.aggregate({ where: { ...COUNTED, createdAt: { gte: startOfMonth } }, _sum: { totalPaise: true }, _count: true }),
    db.order.aggregate({ where: { ...COUNTED, createdAt: { gte: startOfLastMonth, lt: sameDayLastMonth } }, _sum: { totalPaise: true }, _count: true }),
    db.user.count({ where: { role: "CUSTOMER", createdAt: { gte: startOfMonth } } }),
    db.user.count({ where: { role: "CUSTOMER", createdAt: { gte: startOfLastMonth, lt: sameDayLastMonth } } }),
    db.order.groupBy({ by: ["status"], where: { createdAt: { gte: startOfMonth } }, _count: true }),
    // This period plus the one before it (the chart's back layer).
    db.order.findMany({ where: { ...COUNTED, createdAt: { gte: new Date(chartFrom.getTime() - chartDays * DAY) } }, select: { createdAt: true, totalPaise: true } }),
    can("inventory") || can("products")
      ? db.variant.findMany({ where: { isActive: true }, include: { product: { select: { name: true } }, batches: { where: { expiryDate: { gt: now }, recalledAt: null }, select: { qtyOnHand: true } } } })
      : Promise.resolve([]),
    can("inventory")
      ? db.batch.findMany({
        where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { lte: new Date(Date.now() + NEAR_EXPIRY_DAYS * DAY) } },
        include: { variant: { include: { product: { select: { name: true } } } } },
        orderBy: { expiryDate: "asc" },
        take: 8,
      })
      : Promise.resolve([]),
    can("orders") ? db.order.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, number: true, shipName: true, totalPaise: true, status: true, paymentMethod: true, createdAt: true } }) : Promise.resolve([]),
    adminAlerts(me.role),
    can("b2b") ? db.businessAccount.count({ where: { status: "PENDING" } }) : Promise.resolve(0),
    can("b2b") ? db.quote.count({ where: { status: "REQUESTED" } }) : Promise.resolve(0),
    can("b2b") ? db.order.findMany({ where: { paymentMethod: "CREDIT", dueDate: { lt: now }, paymentStatus: { in: ["CREDIT_DUE", "PART_PAID"] }, status: { notIn: ["CANCELLED", "REFUNDED"] } }, select: { totalPaise: true, amountPaidPaise: true, creditNotes: { select: { totalPaise: true } } } }) : Promise.resolve([]),
    can("b2b") ? db.lead.count({ where: { status: "NEW" } }) : Promise.resolve(0),
  ]);

  // Daily sales for the chart, by India date.
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const byDay = new Map<string, { v: number; n: number }>();
  for (const o of chartOrders) {
    const k = key(o.createdAt);
    const cur = byDay.get(k) ?? { v: 0, n: 0 };
    byDay.set(k, { v: cur.v + o.totalPaise, n: cur.n + 1 });
  }
  const points = Array.from({ length: chartDays }, (_, i) => {
    const d = new Date(chartFrom.getTime() + i * DAY);
    const r = byDay.get(key(d)) ?? { v: 0, n: 0 };
    const prev = byDay.get(key(new Date(d.getTime() - chartDays * DAY)))?.v ?? 0;
    return {
      prevPaise: prev,
      label: range === "week" ? d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }),
      full: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }),
      valuePaise: r.v,
      orders: r.n,
    };
  });
  const chartTotal = points.reduce((s, p) => s + p.valuePaise, 0);

  const monthSales = month._sum.totalPaise ?? 0;
  const lastSales = lastMonth._sum.totalPaise ?? 0;
  const salesPct = change(monthSales, lastSales);
  const tiles = [
    { label: "Sales this month", value: rupees(monthSales), pct: salesPct, vs: `vs. ${rupees(lastSales)} last month`, icon: "rupee", art: "sales", tone: "lilac" as const, bg: "/brand/admin/card-sales.webp", ratio: "900 / 424", href: can("reports") ? "/admin/reports" : null },
    { label: "Orders this month", value: String(month._count), pct: change(month._count, lastMonth._count), vs: `vs. ${lastMonth._count} last month`, icon: "bag", art: "orders", tone: "peach" as const, bg: "/brand/admin/card-orders.webp", ratio: "900 / 413", href: can("orders") ? "/admin/orders" : null },
    { label: "New customers", value: String(custNow), pct: change(custNow, custBefore), vs: `vs. ${custBefore} last month`, icon: "users", art: "customers", tone: "butter" as const, bg: "/brand/admin/card-customers.webp", ratio: "900 / 434", href: can("customers") ? "/admin/customers" : null },
  ];

  // Order progress this month, by stage.
  const cnt = (...s: string[]) => byStatusMonth.filter((b) => s.includes(b.status)).reduce((a, b) => a + b._count, 0);
  const stages = [
    { label: "Delivered", n: cnt("DELIVERED"), color: "#2f9a17", dot: "bg-[#2f9a17]" },
    { label: "On the way", n: cnt("SHIPPED", "PACKED"), color: "#f5bd3c", dot: "bg-[#f5bd3c]" },
    { label: "To pack", n: cnt("CONFIRMED", "COD_CONFIRM"), color: "#f49aa8", dot: "bg-[#f49aa8]" },
    { label: "Pending", n: cnt("PENDING_PAYMENT", "RETURN_REQUESTED"), color: "#9edb8c", dot: "bg-[#9edb8c]" },
  ];
  const stageTotal = stages.reduce((s, x) => s + x.n, 0);
  const deliveredPct = stageTotal ? Math.round((stages[0].n / stageTotal) * 100) : 0;
  const R = 52;
  const C = 2 * Math.PI * R;
  const arcs = stages.reduce<{ s: (typeof stages)[number]; len: number; off: number }[]>((acc, s) => {
    const off = acc.length ? acc[acc.length - 1].off + acc[acc.length - 1].len : 0;
    acc.push({ s, len: stageTotal ? (s.n / stageTotal) * C : 0, off });
    return acc;
  }, []);

  const lowStock = variants
    .map((v) => ({ v, stock: v.batches.reduce((s, b) => s + b.qtyOnHand, 0) }))
    .filter((x) => x.stock <= x.v.lowStockAt)
    .sort((a, b) => a.stock - b.stock);
  const overduePaise = overdueCredit.reduce((s, o) => s + orderBalance(o), 0);
  const firstName = (me.name ?? "").split(" ")[0] || "there";
  const waiting = alerts.reduce((s, a) => s + a.count, 0);
  // The packing queue: urgent, then high, then oldest (same order as Pack orders).
  const nextToPack = can("orders") ? await db.order.findMany({ where: { status: "CONFIRMED" }, orderBy: PRIORITY_ORDER, take: 3, select: { id: true, number: true, priority: true, createdAt: true } }) : [];
  const actions = [
    { href: "/admin/orders/new", label: "New phone order", area: "orders", icon: "chat" },
    { href: "/admin/pack", label: "Pack orders", area: "orders", icon: "scan" },
    { href: "/admin/products/new", label: "Add product", area: "products", icon: "box" },
    { href: "/admin/inventory", label: "Receive stock", area: "inventory", icon: "list" },
  ].filter((a) => can(a.area)).slice(0, 3);

  const cheer =
    salesPct !== null && salesPct > 0 ? { title: "You're doing great!", body: `Sales are up ${salesPct}% on the same days last month. Keep going!` }
    : month._count > 0 ? { title: "Steady and growing", body: `${month._count} order${month._count === 1 ? "" : "s"} so far this month. Every parcel counts!` }
    : { title: "A fresh start", body: "A new month, a clean slate. The first order is on its way!" };


  return (
    <div className="grid grid-cols-1 gap-6">
      {/* Header: title over the harvest banner, which also sits behind the top bar */}
      <div className="relative -mx-4 -mt-[84px] h-[250px] overflow-hidden sm:-mx-8 sm:h-[270px]">
        <Art src={ADMIN_ART.banner} className="absolute bottom-[64px] right-0 h-[78%] w-full object-contain object-right-bottom opacity-50 sm:bottom-[70px] sm:opacity-100 lg:w-[72%]" />
        <div className="absolute bottom-16 left-4 sm:bottom-[72px] sm:left-8">
          <h1 className="flex items-center gap-3 text-[40px] leading-none sm:text-5xl">Dashboard <span aria-hidden className="text-4xl">👋</span></h1>
          <p className="mt-2 text-lg font-semibold text-[#3e5236]">Welcome back, {firstName}!</p>
        </div>
      </div>

      {/* Row 1: greeting + stat tiles */}
      <div className="relative -mt-[68px] grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-[1.75fr_1fr_1fr_1fr]" data-tour="dash-sales">
        <section className="card relative min-h-[170px] overflow-hidden !bg-gradient-to-br !from-[#fff7df] !to-[#fde7ae] p-6 sm:col-span-2 xl:col-span-3 2xl:col-span-1">
          {/* Client artwork: sunny valley, open sky on the left for the text, village on the right. */}
          <Art src={ADMIN_ART.greeting} className="absolute inset-0 h-full w-full object-cover object-[78%_55%]" />
          <div className="relative z-10 grid grid-cols-1 max-w-[72%] gap-2">
            <p className="text-[26px] font-extrabold sm:whitespace-nowrap leading-tight text-[#173d0e]">{greeting(now)}! <span aria-hidden>☀️</span></p>
            <p className="text-[15px] font-semibold text-[#3e5236]">
              {today._count > 0 ? <>Today so far: <b className="text-[#1f3318]">{rupees(today._sum.totalPaise ?? 0)}</b> from {today._count} order{today._count === 1 ? "" : "s"}.</> : "No sales yet today. Let's make today amazing!"}
            </p>
            {actions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {actions.map((a, i) => (
                  <Link key={a.href} href={a.href}
                    className={i === 0
                      ? "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-b from-[#3fa21d] to-[#1b7a05] px-3.5 py-2 text-xs font-extrabold text-white shadow-[0_8px_16px_-10px_rgba(27,90,10,.9)] hover:brightness-110"
                      : "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3.5 py-2 text-xs font-extrabold text-[#1f3318] shadow-[0_6px_14px_-10px_rgba(120,80,20,.7)] hover:bg-[#fffdf6]"}>
                    <Icon name={i === 0 ? "chat" : a.icon} className="h-3.5 w-3.5" />{a.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
        {tiles.map((t, i) => {
          const inner = (
            <>
              {/* Client artwork card (elephant / fawn / rabbit meadow) behind the numbers. */}
              <Art src={t.bg} className="absolute inset-0 -z-10 h-full w-full object-fill" />
              <span className="flex items-center gap-3">
                <Art3D name={t.art} className="h-11 w-11 drop-shadow-sm" />
                <span className="text-[16px] font-extrabold text-[#1f3318]">{t.label}</span>
              </span>
              <span className="mt-2 flex items-center gap-3">
                <span className="tnum text-[38px] font-extrabold leading-none tracking-tight text-[#1f3318]">{t.value}</span>
                <Trend pct={t.pct} />
              </span>
              <span className="w-fit rounded-full bg-white/75 px-2.5 py-0.5 text-sm font-semibold text-[#4a5c42] backdrop-blur-sm">{t.vs}</span>
            </>
          );
          // The tile takes the shape of its picture (same width-to-height ratio), so the whole card art shows
          // uncropped and its own rounded border is the tile's edge.
          // Two-across (tablet up to 1280px) with an odd count: the last tile sits centred under the others, same size.
          const lone = tiles.length % 2 === 1 && i === tiles.length - 1 ? " sm:col-span-2 sm:w-[calc(50%-10px)] sm:justify-self-center xl:col-span-1 xl:w-auto xl:justify-self-stretch" : "";
          const cls = `relative isolate grid content-start gap-1 overflow-hidden rounded-[22px] px-[6%] pt-[4%] pb-3 drop-shadow-[0_10px_14px_rgba(60,80,30,.12)]${lone}`;
          return t.href ? (
            <Link key={t.label} href={t.href} style={{ aspectRatio: t.ratio }} className={`${cls} transition hover:-translate-y-0.5`}>{inner}</Link>
          ) : (
            <div key={t.label} style={{ aspectRatio: t.ratio }} className={cls}>{inner}</div>
          );
        })}
      </div>

      {/* Row 2: chart + to-do */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.75fr_1fr]">
        <section className="card grid grid-cols-1 gap-2 p-6" aria-labelledby="activity-h">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="activity-h" className="text-[22px]">Sales overview</h2>
              <p className="text-sm font-semibold text-[#5d6f55]">{rupees(chartTotal, { decimals: true })} in the last {chartDays} days</p>
            </div>
            <div className="flex rounded-full bg-[#edf6e6] p-1 text-sm font-extrabold" aria-label="Chart period">
              {(["week", "month"] as const).map((r) => (
                <Link key={r} href={r === "week" ? "/admin" : "/admin?range=month"} aria-current={range === r ? "true" : undefined} scroll={false}
                  className={`rounded-full px-4 py-1.5 ${range === r ? "bg-gradient-to-b from-[#3fa21d] to-[#1b7a05] text-white shadow-[0_6px_12px_-8px_rgba(27,90,10,.9)]" : "text-[#1f3318]"}`}>
                  {r === "week" ? "This week" : "30 days"}
                </Link>
              ))}
            </div>
          </div>
          <SalesChart points={points} periodLabel={range === "week" ? "This week" : "Last 30 days"} prevLabel={range === "week" ? "Week before" : "30 days before"} />
        </section>

        <section className="card grid grid-cols-1 content-start gap-2 p-6" aria-labelledby="todo-h" data-tour="dash-queue">
          <div className="flex items-center justify-between">
            <h2 id="todo-h" className="flex items-center gap-2 text-[22px]">
              <svg viewBox="0 0 24 24" className="h-7 w-7 text-[#1b7a05]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4" /></svg>
              To do
            </h2>
            {can("orders") && <Link href="/admin/orders" className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-sm font-extrabold text-[#1f3318] ring-1 ring-[#dfead6] hover:bg-[#f7fbf3]">View all <Icon name="chevron" className="h-4 w-4" /></Link>}
          </div>
          {alerts.length === 0 ? (
            <p className="rounded-2xl bg-leaf-50 p-4 text-sm text-ink-soft">All caught up. Nothing is waiting for you right now. 🎉</p>
          ) : (
            <ul className="divide-y divide-[#ecf2e6]">
              {alerts.slice(0, 6).map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex items-center gap-3 rounded-xl py-2.5 hover:bg-[#f5faf1]">
                    {ALERT_ART[a.key] ? <Art3D name={ALERT_ART[a.key]} className="h-11 w-11" /> : <span className={`clay h-11 w-11 shrink-0 ${TONES[a.tone].icon}`}><Icon name={a.icon} className="h-5 w-5" /></span>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-extrabold text-[#1f3318]">{a.label}</span>
                      <span className="block text-xs font-semibold text-[#86937e]">{a.count} waiting</span>
                    </span>
                    <span className={`pill min-w-[68px] justify-center ${PILL[a.tone]}`}>To do</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {nextToPack.length > 0 && (
            <div className="grid grid-cols-1 gap-1 border-t border-[#ecf2e6] pt-3" aria-labelledby="next-pack-h">
              <h3 id="next-pack-h" className="text-sm font-extrabold text-[#1f3318]">Next to pack <span className="font-semibold text-[#86937e]">(priority, then oldest)</span></h3>
              <ul className="grid grid-cols-1 gap-1 text-sm">
                {nextToPack.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-1.5">
                    <PriorityMark priority={o.priority} />
                    <Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link>
                    <span className="text-xs text-ink-faint">{o.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Row 3: order progress + reminder + encouragement */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-[1fr_1.05fr_1.1fr]">
        <section className="card relative grid grid-cols-1 gap-3 overflow-hidden p-6" aria-labelledby="progress-h">
          <div className="flex items-center justify-between gap-2">
            <h2 id="progress-h" className="text-[22px] leading-tight">Order progress <span className="block text-xs font-semibold text-[#86937e]">this month</span></h2>
            {can("orders") && <Link href="/admin/orders" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-[#1f3318] ring-1 ring-[#dfead6]">View all <Icon name="chevron" className="h-3.5 w-3.5" /></Link>}
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <div className="relative h-36 w-36 shrink-0">
              <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label={`${deliveredPct}% of this month's orders delivered`}>
                <circle cx="70" cy="70" r={R} fill="none" stroke="#e4f1dc" strokeWidth="20" />
                {arcs.filter((a) => a.len > 0).map((a) => (
                  <circle key={a.s.label} cx="70" cy="70" r={R} fill="none" stroke={a.s.color} strokeWidth="20" strokeDasharray={`${a.len} ${C - a.len}`} strokeDashoffset={-a.off} />
                ))}
              </svg>
              <span className="absolute inset-0 grid place-content-center text-center" aria-hidden>
                <span className="tnum text-[28px] font-extrabold leading-none text-[#1f3318]">{deliveredPct}%</span>
                <span className="mt-1 text-xs font-semibold text-[#5d6f55]">Delivered</span>
              </span>
            </div>
            <ul className="grid grid-cols-1 flex-1 gap-2.5 text-[15px]">
              {stages.map((s) => (
                <li key={s.label} className="flex items-center gap-2.5">
                  <span className={`h-3.5 w-3.5 rounded-full ${s.dot}`} aria-hidden />
                  <span className="flex-1 font-semibold text-[#1f3318]">{s.label}</span>
                  <span className="tnum font-extrabold">{s.n}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="card relative grid grid-cols-1 min-h-[190px] content-center overflow-hidden !bg-gradient-to-br !from-[#f2f9ec] !to-[#e0f1d4] p-6" aria-labelledby="remind-h">
          <Art src={ADMIN_ART.reminder} className="absolute -bottom-2 right-0 w-[46%] max-w-[210px]" />
          <div className="relative z-10 grid grid-cols-1 max-w-[58%] gap-2">
            <h2 id="remind-h" className="flex items-center gap-2 text-[22px]"><span aria-hidden>🔔</span> Don&apos;t forget!</h2>
            <p className="text-[15px] font-semibold text-[#3e5236]">
              {waiting > 0 ? <>You have <b className="text-[#1f3318]">{waiting}</b> thing{waiting === 1 ? "" : "s"} waiting. First up: {alerts[0].label}.</> : "Nothing is waiting. Maybe add a new product or offer?"}
            </p>
            <Link href={alerts[0]?.href ?? (can("products") ? "/admin/products" : "/admin")} className="mt-1 inline-flex items-center gap-1.5 justify-self-start rounded-full bg-gradient-to-b from-[#3fa21d] to-[#1b7a05] px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_8px_16px_-10px_rgba(27,90,10,.9)] hover:brightness-110">
              {waiting > 0 ? "View tasks" : "Browse products"} <Icon name="chevron" className="h-4 w-4" />
            </Link>
          </div>
        </section>

        <section className="card relative min-h-[190px] overflow-hidden !bg-gradient-to-b !from-[#fffaf0] !to-[#fff3d6] p-6 lg:col-span-2 xl:col-span-1" aria-labelledby="cheer-h">
          <Art src={ADMIN_ART.cheer} className="absolute inset-x-0 bottom-0 h-[62%] w-full object-contain object-bottom" />
          <div className="relative z-10 flex items-start gap-3">
            <Art src={ADMIN_ART.sprout} className="h-16 w-16 shrink-0 object-contain" />
            <div className="grid grid-cols-1 gap-1">
              <h2 id="cheer-h" className="text-[22px]">{cheer.title} <span aria-hidden className="text-[#2f9a17]">♥</span></h2>
              <p className="text-[15px] font-semibold text-[#3e5236]">{cheer.body}</p>
            </div>
          </div>
        </section>
      </div>

      {/* Row 4: latest orders + stock */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.4fr_1fr]">
        {can("orders") && (
          <section className="card overflow-hidden" aria-labelledby="latest-h">
            <div className="flex items-center justify-between px-6 pt-5">
              <h2 id="latest-h" className="text-[22px]">Latest orders</h2>
              <Link href="/admin/orders" className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-sm font-extrabold text-[#1f3318] ring-1 ring-[#dfead6]">View all <Icon name="chevron" className="h-4 w-4" /></Link>
            </div>
            {recent.length === 0 ? <p className="p-6 text-sm text-ink-soft">No orders yet.</p> : (
              <div className="overflow-x-auto p-3">
                <table className="w-full min-w-[520px] text-sm">
                  <tbody className="divide-y divide-[#ecf2e6]">
                    {recent.map((o) => (
                      <tr key={o.id} className="hover:bg-[#f5faf1]">
                        <td className="whitespace-nowrap px-3 py-3"><Link href={`/admin/orders/${o.id}`} className="font-extrabold text-[#1b7a05] hover:underline">{o.number}</Link></td>
                        <td className="font-semibold">{o.shipName}</td>
                        <td className="whitespace-nowrap text-xs text-ink-faint">{o.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</td>
                        <td><span className="pill whitespace-nowrap bg-[#e2f2d8] text-[#1b7a05]">{ORDER_STATUS_LABEL[o.status]}</span></td>
                        <td className="tnum px-3 text-right font-extrabold">{rupees(o.totalPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
        {(can("inventory") || can("products")) && (
          <section className="card grid grid-cols-1 content-start gap-3 self-start p-6" aria-labelledby="stock-h" data-tour="dash-stock">
            <div className="flex items-center justify-between">
              <h2 id="stock-h" className="text-[22px]">Stock watch</h2>
              {can("inventory") && <Link href="/admin/inventory" className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-sm font-extrabold text-[#1f3318] ring-1 ring-[#dfead6]">Inventory <Icon name="chevron" className="h-4 w-4" /></Link>}
            </div>
            {lowStock.length === 0 && nearExpiry.length === 0 ? (
              <p className="rounded-2xl bg-[#e8f6ea] p-4 text-sm font-semibold text-[#2f6b47]">Everything is well stocked and nothing is close to expiry. 🌾</p>
            ) : (
              <ul className="grid grid-cols-1 gap-2 text-sm">
                {lowStock.slice(0, 5).map(({ v, stock }) => (
                  <li key={v.id} className="flex items-center gap-3 rounded-2xl bg-[#fff6dc] px-3 py-2">
                    <Art3D name="products" className="h-8 w-8" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{v.product.name} · {v.label}</span>
                    <span className={`tnum font-extrabold ${stock === 0 ? "text-[#c84a3a]" : "text-[#a77a10]"}`}>{stock === 0 ? "Out" : `${stock} left`}</span>
                  </li>
                ))}
                {nearExpiry.slice(0, 4).map((b) => (
                  <li key={b.id} className="flex items-center gap-3 rounded-2xl bg-[#fff0e6] px-3 py-2">
                    <span className={`clay h-8 w-8 shrink-0 ${TONES.peach.icon}`}><Icon name="clock" className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{b.variant.product.name} · <span className="font-mono text-xs">{b.batchNo}</span></span>
                    <span className="tnum shrink-0 text-xs font-bold text-[#c2603a]">{b.qtyOnHand} · exp {b.expiryDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {can("b2b") && (
        <section className="grid grid-cols-1 gap-3" aria-labelledby="b2b-h" data-tour="dash-b2b">
          <h2 id="b2b-h" className="text-[22px]">Business (B2B)</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { n: String(b2bPending), l: "Applications to review", href: "/admin/b2b?status=PENDING", icon: "building", art: "b2b-apply", tone: "lilac" as const },
              { n: String(quotesRequested), l: "Quotes to price", href: "/admin/b2b/quotes", icon: "ticket", art: "quotes", tone: "mint" as const },
              { n: rupees(overduePaise), l: "Overdue credit", href: "/admin/b2b", icon: "wallet", art: dashArt("overdue-credit", "payments"), tone: "peach" as const },
              { n: String(newLeads), l: "New enquiries", href: "/admin/b2b/leads", icon: "megaphone", art: dashArt("new-enquiries", "customers"), tone: "butter" as const },
            ].map((t) => (
              <Link key={t.l} href={t.href} className="card flex items-center gap-4 p-4 transition hover:-translate-y-0.5">
                {"art" in t && t.art ? <Art3D name={t.art} className="h-12 w-12" /> : <span className={`clay h-12 w-12 shrink-0 ${TONES[t.tone].icon}`}><Icon name={t.icon} className="h-6 w-6" /></span>}
                <span><span className="tnum block text-2xl font-extrabold text-[#1f3318]">{t.n}</span><span className="text-sm font-semibold text-[#5d6f55]">{t.l}</span></span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
