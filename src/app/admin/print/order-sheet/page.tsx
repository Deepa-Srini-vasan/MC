import Link from "next/link";
import { db } from "@/lib/core/db";
import { getStoreLegal } from "@/lib/content/storeContent";
import { pageGuard } from "../../(panel)/guard";
import { filterQuery, ordersOrderBy, ordersWhere, parseFilters } from "../../(panel)/orders/filters";
import { fromAddress, parseIds } from "../orders";
import { printOrders } from "./data";
import { OrderSheets } from "./OrderSheets";

export const metadata = { title: "Print orders" };

const MAX = 200;

/** Orders → Print orders…: the ticked orders, or (nothing ticked) every order in the list with its filters and sort. */
export default async function PrintOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const sp = await searchParams;
  const ids = parseIds(sp);
  const f = parseFilters(Object.fromEntries(new URLSearchParams(typeof sp.back === "string" ? sp.back : "")));
  const where = ids.length ? { id: { in: ids } } : ordersWhere(f);
  const [found, orders, from, legal] = await Promise.all([
    db.order.count({ where }),
    printOrders(where, ordersOrderBy(f), MAX),
    fromAddress(),
    getStoreLegal(),
  ]);
  const q = filterQuery(f);
  const back = ids.length === 1 && !q ? `/admin/orders/${ids[0]}` : `/admin/orders${q ? `?${q}` : ""}`;
  if (orders.length === 0) {
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <p className="card p-6 text-ink-soft">No orders to print. <Link href="/admin/orders" className="font-semibold text-leaf-700 underline">Back to orders</Link></p>
      </div>
    );
  }
  return (
    <OrderSheets
      orders={orders}
      back={back}
      limit={found > orders.length ? { found, shown: orders.length } : null}
      store={{ name: from.name, address: from.address, gstin: legal.gstin, fssai: legal.fssai }}
      printedAt={new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
    />
  );
}
