import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { supplierBalances } from "@/lib/inventory/purchasing";
import { pageGuard } from "../guard";
import { Icon } from "../icons";
import { deleteSupplier } from "../../deleteActions";
import { RowActions } from "../RowActions";
import { switchSupplier } from "../../switchActions";

export const metadata = { title: "Suppliers" };

const SHOW = ["active", "inactive", "all"] as const;

export default async function Suppliers({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const q = one("q").trim().slice(0, 60);
  const show = (SHOW as readonly string[]).includes(one("show")) ? (one("show") as (typeof SHOW)[number]) : "active";

  const where: Prisma.SupplierWhereInput = {
    ...(show === "all" ? {} : { isActive: show === "active" }),
    ...(q ? { OR: [{ name: ci(q) }, { contactName: ci(q) }, { phone: { contains: q } }, { gstin: { contains: q.toUpperCase() } }, { city: ci(q) }] } : {}),
  };
  const [suppliers, counts] = await Promise.all([
    db.supplier.findMany({ where, orderBy: { name: "asc" }, take: 300 }),
    db.supplier.groupBy({ by: ["isActive"], _count: { _all: true } }),
  ]);
  const balances = await supplierBalances(suppliers.map((s) => s.id));
  const countOf = { active: 0, inactive: 0, all: 0 };
  for (const c of counts) {
    countOf[c.isActive ? "active" : "inactive"] = c._count._all;
    countOf.all += c._count._all;
  }
  const totals = suppliers.reduce(
    (t, s) => {
      const b = balances.get(s.id);
      return { open: t.open + (b?.openPOs ?? 0), owed: t.owed + Math.max(0, b?.owed ?? 0), overdue: t.overdue + (b?.overdue ?? 0) };
    },
    { open: 0, owed: 0, overdue: 0 },
  );
  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const m = { show: show === "active" ? undefined : show, q: q || undefined, ...o };
    for (const [k, v] of Object.entries(m)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin/suppliers?${s}` : "/admin/suppliers";
  };
  const chip = (on: boolean) => `pill border px-3 py-1 ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Suppliers</h1>
          <p className="text-sm text-ink-soft">Who you buy packs and materials from, what&apos;s on order and what you owe them.</p>
        </div>
        <nav aria-label="Supplier tools" className="flex flex-wrap gap-2">
          <Link href="/admin/purchase-orders" className="btn-ghost">Purchase orders</Link>
          <Link href="/admin/suppliers/new" className="btn-primary">Add supplier</Link>
        </nav>
      </div>

      <dl className="tnum grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile icon="truck" label="Open purchase orders" value={String(totals.open)} />
        <Tile icon="rupee" label="Amount owed" value={rupees(totals.owed)} />
        <Tile icon="clock" label="Overdue to pay" value={rupees(totals.overdue)} warn={totals.overdue > 0} />
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter suppliers" className="flex flex-wrap gap-2">
          {SHOW.map((s) => (
            <Link key={s} href={href({ show: s === "active" ? undefined : s })} className={chip(show === s)} aria-current={show === s ? "page" : undefined}>
              {s === "active" ? "Active" : s === "inactive" ? "Deactivated" : "All"} <span className="tnum ml-1 opacity-75">{countOf[s]}</span>
            </Link>
          ))}
        </nav>
        <form className="flex w-full gap-2 sm:w-auto" aria-label="Search suppliers">
          {show !== "active" && <input type="hidden" name="show" value={show} />}
          <label htmlFor="sq" className="sr-only">Search suppliers</label>
          <input id="sq" name="q" defaultValue={q} className="input sm:w-64" placeholder="Name, contact, phone, GSTIN, city" />
          <button className="btn-ghost">Search</button>
        </form>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">Suppliers</caption>
          <thead className="border-b border-line text-left text-xs uppercase">
            <tr>
              <th scope="col" className="px-4 py-3">Supplier</th><th scope="col">Contact</th><th scope="col">Terms</th>
              <th scope="col" className="text-right">Open POs</th><th scope="col" className="text-right">Owed</th><th scope="col" className="px-4 text-right">Overdue</th><th scope="col" className="row-actions px-4">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {suppliers.map((s) => {
              const b = balances.get(s.id);
              return (
                <tr key={s.id} className="hover:bg-leaf-50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/suppliers/${s.id}`} className="font-semibold text-leaf-700 hover:underline">{s.name}</Link>
                    {!s.isActive && <span className="pill ml-2 bg-line text-ink-soft">Deactivated</span>}
                    <span className="block text-xs text-ink-faint">{[s.city, s.state].filter(Boolean).join(", ") || "—"}{s.gstin ? <> · <span className="font-mono">{s.gstin}</span></> : ""}</span>
                  </td>
                  <td>{s.contactName ?? "—"}<span className="tnum block text-xs text-ink-faint">{s.phone ?? ""}</span></td>
                  <td>{s.paymentDays ? `${s.paymentDays} days` : "On delivery"}</td>
                  <td className="tnum text-right">{b?.openPOs || "–"}</td>
                  <td className="tnum text-right">{b && b.owed ? rupees(b.owed) : "–"}</td>
                  <td className={`tnum px-4 text-right ${b?.overdue ? "font-semibold text-red-700" : ""}`}>{b?.overdue ? rupees(b.overdue) : "–"}</td>
                  <td className="row-actions px-4"><RowActions label={s.name} view={`/admin/suppliers/${s.id}`} edit={`/admin/suppliers/${s.id}/edit`} toggle={{ action: switchSupplier, id: s.id, on: s.isActive, confirm: `Switch off “${s.name}”? It won't be offered for new purchase orders; its history stays.` }} del={{ action: deleteSupplier, id: s.id, confirm: `Delete the supplier “${s.name}”? This can't be undone.` }} /></td>
                </tr>
              );
            })}
            {suppliers.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-ink-soft">{q ? "No suppliers match your search." : <>No suppliers yet. <Link href="/admin/suppliers/new" className="text-leaf-700 underline">Add your first supplier</Link>.</>}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Tile({ icon, label, value, warn }: { icon: string; label: string; value: string; warn?: boolean }) {
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className={`clay h-10 w-10 shrink-0 ${warn ? "bg-red-100 text-red-700" : "bg-leaf-100 text-leaf-700"}`} aria-hidden><Icon name={icon} /></span>
      <div><dt className="text-xs text-ink-soft">{label}</dt><dd className={`text-xl font-bold ${warn ? "text-red-700" : ""}`}>{value}</dd></div>
    </div>
  );
}
