import Link from "next/link";
import { db } from "@/lib/core/db";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import { pageGuard } from "../../guard";
import { NewOrderForm, type VariantOption } from "./NewOrderForm";

export const metadata = { title: "New order" };

export default async function NewOrder() {
  await pageGuard("orders");
  const now = new Date();
  const variants = await db.variant.findMany({
    where: { isActive: true, product: { isActive: true } },
    include: { product: { select: { name: true } }, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 } }, select: { qtyOnHand: true } } },
    orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
  });
  const options: VariantOption[] = variants.map((v) => ({
    id: v.id,
    name: v.product.name,
    label: v.label,
    sku: v.sku,
    pricePaise: v.pricePaise,
    mrpPaise: v.mrpPaise,
    stock: v.batches.reduce((s, b) => s + b.qtyOnHand, 0),
  }));
  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
        <h1 className="page-title">New order</h1>
        <p className="text-sm text-ink-soft">For orders taken by phone, WhatsApp or in the store. Prices, GST, stock and coupons work exactly as on the website.</p>
      </div>
      <NewOrderForm variants={options} states={INDIAN_STATES} />
    </div>
  );
}
