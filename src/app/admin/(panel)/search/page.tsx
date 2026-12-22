import Link from "next/link";
import { db, ci } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { pageGuard } from "../guard";
import { Icon } from "../icons";

export const metadata = { title: "Search" };

/** One search box for orders (number, name, phone, AWB), customers (name, phone, email) and products (name, SKU). */
export default async function AdminSearch({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await pageGuard("dashboard");
  const can = (a: string) => ROLE_ACCESS[me.role]?.includes(a) ?? false;
  const q = ((await searchParams).q ?? "").trim().slice(0, 60);
  const digits = q.replace(/\D/g, "");
  const none = Promise.resolve([]);

  const [orders, customers, products] = q.length < 2 ? [[], [], []] : await Promise.all([
    can("orders")
      ? db.order.findMany({
        where: { OR: [{ number: { contains: q.toUpperCase() } }, { shipName: ci(q) }, ...(digits.length >= 4 ? [{ shipPhone: { contains: digits } }] : []), { awb: ci(q) }] },
        orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, number: true, shipName: true, status: true, totalPaise: true, createdAt: true },
      })
      : none,
    can("customers")
      ? db.user.findMany({
        where: { role: "CUSTOMER", OR: [{ name: ci(q) }, { email: ci(q) }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] },
        take: 10, select: { id: true, name: true, phone: true, email: true },
      })
      : none,
    can("products")
      ? db.product.findMany({
        where: { OR: [{ name: ci(q) }, { variants: { some: { sku: { contains: q.toUpperCase() } } } }] },
        take: 10, select: { id: true, name: true, isActive: true, imageColor: true, category: { select: { name: true } } },
      })
      : none,
  ]);
  const total = orders.length + customers.length + products.length;

  const Section = ({ title, icon, children, empty }: { title: string; icon: string; children: React.ReactNode; empty: boolean }) => (
    <section className="card overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-line px-5 py-3"><Icon name={icon} className="h-[18px] w-[18px] text-leaf-600" />{title}</h2>
      {empty ? <p className="px-5 py-4 text-sm text-ink-soft">No matches.</p> : <ul className="divide-y divide-line text-sm">{children}</ul>}
    </section>
  );

  return (
    <div className="grid max-w-4xl gap-5">
      <div>
        <h1 className="page-title">Search</h1>
        <p className="text-sm text-ink-soft">{q.length < 2 ? "Type at least 2 letters in the search box above." : `${total} result${total === 1 ? "" : "s"} for “${q}”`}</p>
      </div>
      {q.length >= 2 && (
        <div className="grid gap-5">
          {can("orders") && (
            <Section title="Orders" icon="bag" empty={!orders.length}>
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-leaf-50">
                  <Link href={`/admin/orders/${o.id}`} className="font-bold text-leaf-700 hover:underline">{o.number}</Link>
                  <span className="text-ink-soft">{o.shipName} · {o.createdAt.toLocaleDateString("en-IN")}</span>
                  <span className="pill bg-leaf-100 text-leaf-800">{ORDER_STATUS_LABEL[o.status]}</span>
                  <span className="tnum font-bold">{rupees(o.totalPaise)}</span>
                </li>
              ))}
            </Section>
          )}
          {can("customers") && (
            <Section title="Customers" icon="users" empty={!customers.length}>
              {customers.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-leaf-50">
                  <Link href={`/admin/customers/${c.id}`} className="font-bold text-leaf-700 hover:underline">{c.name ?? "—"}</Link>
                  <span className="tnum text-ink-soft">{c.phone}{c.email ? ` · ${c.email}` : ""}</span>
                </li>
              ))}
            </Section>
          )}
          {can("products") && (
            <Section title="Products" icon="box" empty={!products.length}>
              {products.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-leaf-50">
                  <Link href={`/admin/products/${p.id}`} className="flex items-center gap-3 font-bold text-leaf-700 hover:underline">
                    <span className="h-7 w-7 rounded-lg" style={{ background: p.imageColor }} aria-hidden />{p.name}
                  </Link>
                  <span className="text-ink-soft">{p.category.name}{p.isActive ? "" : " · hidden"}</span>
                </li>
              ))}
            </Section>
          )}
        </div>
      )}
    </div>
  );
}
