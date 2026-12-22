import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { toCsv, inr } from "@/lib/core/csv";
import { istDay } from "@/lib/finance/reports";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { logActivity } from "@/lib/core/audit";
import { PRIORITY_LABEL } from "@/lib/orders/orderTags";
import { parseFilters, ordersWhere, ordersOrderBy, PAYMENT_METHOD_LABEL, SOURCE_LABEL } from "@/app/admin/(panel)/orders/filters";

const MAX_ROWS = 20_000;

/** Orders list as CSV for Excel, using the same filters as Admin → Orders. */
export async function GET(req: Request) {
  const staff = await requireStaff("orders");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const f = parseFilters(sp);
  const orders = await db.order.findMany({
    where: ordersWhere(f),
    orderBy: ordersOrderBy(f),
    take: MAX_ROWS,
    include: { business: { select: { businessName: true } }, items: { select: { qty: true } }, tags: { select: { tag: { select: { name: true } } } } },
  });
  const header = [
    "Order", "Date", "Time", "Channel", "Source", "Entered by", "Customer", "Business", "Phone", "City", "State", "Pincode", "Status",
    "Payment method", "Payment status", "Units", "Goods (₹)", "Discount (₹)", "Points used (₹)", "Shipping (₹)", "COD fee (₹)", "GST included (₹)",
    "Total (₹)", "Refunded (₹)", "Coupon / referral", "Courier", "AWB", "Priority", "Tags",
  ];
  const rows = orders.map((o) => [
    o.number, istDay(o.createdAt), o.createdAt.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }),
    o.channel, SOURCE_LABEL[o.source] ?? o.source, o.createdBy, o.shipName, o.business?.businessName ?? null, o.shipPhone, o.shipCity, o.shipState, o.shipPincode,
    ORDER_STATUS_LABEL[o.status] ?? o.status, PAYMENT_METHOD_LABEL[o.paymentMethod] ?? o.paymentMethod, o.paymentStatus,
    o.items.reduce((s, i) => s + i.qty, 0), inr(o.subtotalPaise), inr(o.discountPaise), inr(o.pointsValuePaise), inr(o.shippingPaise), inr(o.codFeePaise),
    inr(o.taxPaise), inr(o.totalPaise), inr(o.refundedPaise), o.couponCode, o.courier, o.awb,
    PRIORITY_LABEL[o.priority] ?? "Normal", o.tags.map((t) => t.tag.name).join(", ") || null,
  ]);
  await logActivity(staff.phone, "orders", "exported orders", { detail: `${orders.length} rows${Object.keys(f).some((k) => f[k as keyof typeof f]) ? ` · ${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()}` : ""}` });
  const name = [f.from && `from-${f.from}`, f.to && `to-${f.to}`, f.status?.toLowerCase()].filter(Boolean).join("_") || istDay(new Date());
  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee_orders_${name}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
