import Link from "next/link";
import { db } from "@/lib/core/db";
import { INDIAN_STATES } from "@/lib/core/indianStates";
import { MAIN_WAREHOUSE_ID, parseStates, TRANSFER_STATUS } from "@/lib/inventory/warehouseRules";
import { listWarehouses } from "@/lib/inventory/warehouses";
import { saveWarehouse } from "../../warehouseActions";
import { pageGuard } from "../guard";
import { ActionForm } from "../suppliers/ActionForm";
import { DeleteButton } from "../DeleteButton";
import { deleteWarehouse } from "../../deleteActions";
import { switchWarehouse } from "../../switchActions";
import { RowActions } from "../RowActions";

export const metadata = { title: "Warehouses" };

type W = Awaited<ReturnType<typeof listWarehouses>>[number];

function WarehouseFields({ w }: { w?: W }) {
  const k = w?.id ?? "new";
  const chosen = new Set(parseStates(w?.states));
  return (
    <>
      {w && <input type="hidden" name="id" value={w.id} />}
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr_6rem]">
        <div><label className="label" htmlFor={`code-${k}`}>Code</label><input id={`code-${k}`} name="code" defaultValue={w?.code} maxLength={8} required className="input font-mono uppercase" placeholder="CHN" /></div>
        <div><label className="label" htmlFor={`name-${k}`}>Name</label><input id={`name-${k}`} name="name" defaultValue={w?.name} maxLength={60} required className="input" placeholder="Chennai warehouse" /></div>
        <div><label className="label" htmlFor={`so-${k}`}>Order</label><input id={`so-${k}`} name="sortOrder" type="number" min={0} max={999} defaultValue={w?.sortOrder ?? 10} className="input tnum" /></div>
      </div>
      <div><label className="label" htmlFor={`ad-${k}`}>Address <span className="font-normal normal-case">(optional)</span></label><input id={`ad-${k}`} name="address" defaultValue={w?.address ?? ""} maxLength={200} className="input" /></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor={`ci-${k}`}>City</label><input id={`ci-${k}`} name="city" defaultValue={w?.city ?? ""} maxLength={60} className="input" /></div>
        <div><label className="label" htmlFor={`pi-${k}`}>Pincode</label><input id={`pi-${k}`} name="pincode" defaultValue={w?.pincode ?? ""} inputMode="numeric" maxLength={6} className="input tnum" /></div>
        <div><label className="label" htmlFor={`ph-${k}`}>Phone</label><input id={`ph-${k}`} name="phone" defaultValue={w?.phone ?? ""} inputMode="numeric" maxLength={10} className="input tnum" /></div>
      </div>
      <div>
        <label className="label" htmlFor={`st-${k}`}>Ships first to these states</label>
        <select id={`st-${k}`} name="states" multiple size={6} defaultValue={[...chosen]} className="input">
          {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <p className="mt-1 text-xs text-ink-soft">Hold Ctrl (⌘ on Mac) to pick several. Orders to these states take stock from here first; others use the order number above (lower first).</p>
      </div>
      {w && w.id !== MAIN_WAREHOUSE_ID && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={w.isActive} /> Active (switch off only when it holds no stock)</label>
      )}
      {w?.id === MAIN_WAREHOUSE_ID && <input type="hidden" name="isActive" value="on" />}
    </>
  );
}

export default async function Warehouses() {
  await pageGuard("inventory");
  const now = new Date();
  const [warehouses, stock, open] = await Promise.all([
    listWarehouses(),
    db.batch.groupBy({ by: ["warehouseId"], where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { gt: now } }, _sum: { qtyOnHand: true }, _count: { _all: true } }),
    db.stockTransfer.groupBy({ by: ["status"], where: { status: { in: ["DRAFT", "IN_TRANSIT"] } }, _count: { _all: true } }),
  ]);
  const units = new Map(stock.map((s) => [s.warehouseId, { units: s._sum.qtyOnHand ?? 0, batches: s._count._all }]));
  const openCount = (s: string) => open.find((o) => o.status === s)?._count._all ?? 0;

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Warehouses</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Every batch sits in one warehouse. Customers can buy the total across all warehouses; each order takes its stock from the
            warehouses that ship to its state first, then by order, and within a warehouse from the batch that expires first.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/warehouses/transfers" className="btn-ghost">
            Stock transfers{openCount("IN_TRANSIT") ? ` · ${openCount("IN_TRANSIT")} ${TRANSFER_STATUS.IN_TRANSIT.label.toLowerCase()}` : ""}{openCount("DRAFT") ? ` · ${openCount("DRAFT")} draft` : ""}
          </Link>
          {warehouses.filter((w) => w.isActive).length > 1 && <Link href="/admin/warehouses/transfers/new" className="btn-primary">New transfer</Link>}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">Warehouses</caption>
          <thead className="text-left text-xs uppercase text-ink-soft">
            <tr><th scope="col" className="px-5 py-2">Warehouse</th><th scope="col">Ships first to</th><th scope="col" className="text-right">Order</th><th scope="col" className="px-5 text-right">Sellable stock</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {warehouses.map((w) => {
              const s = units.get(w.id);
              return (
                <tr key={w.id} className={w.isActive ? "" : "text-ink-soft"}>
                  <td className="px-5 py-2">
                    <span className="font-mono font-semibold">{w.code}</span> · {w.name}
                    {!w.isActive && <span className="pill ml-2 bg-line text-ink-soft">Off</span>}
                    {w.city && <span className="block text-xs text-ink-soft">{w.city}{w.pincode ? ` ${w.pincode}` : ""}</span>}
                  </td>
                  <td className="py-2">{w.states || <span className="text-ink-faint">—</span>}</td>
                  <td className="tnum py-2 text-right">{w.sortOrder}</td>
                  <td className="tnum px-5 py-2 text-right">
                    <Link href={`/admin/inventory?warehouse=${w.id}`} className="text-leaf-700 underline">{s?.units ?? 0} units</Link>
                    <span className="block text-xs text-ink-soft">{s?.batches ?? 0} batch{s?.batches === 1 ? "" : "es"}</span>
                  </td>
                  <td className="row-actions px-4 py-2">
                    <RowActions label={`warehouse ${w.code}`} edit={`#wh-${w.id}`}
                      toggle={w.id === MAIN_WAREHOUSE_ID ? undefined : { action: switchWarehouse, id: w.id, on: w.isActive, confirm: `Switch off ${w.code}? It stops shipping orders until switched on.` }}
                      del={w.id === MAIN_WAREHOUSE_ID ? undefined : { action: deleteWarehouse, id: w.id, confirm: `Delete the warehouse ${w.code} (${w.name})? This can't be undone.` }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="grid gap-3" aria-labelledby="edit-h">
        <h2 id="edit-h" className="font-bold">Edit</h2>
        {warehouses.map((w) => (
          <details key={w.id} id={`wh-${w.id}`} className="card scroll-mt-24">
            <summary className="cursor-pointer px-5 py-3 font-semibold"><span className="font-mono">{w.code}</span> · {w.name}</summary>
            <ActionForm action={saveWarehouse} submitLabel="Save warehouse" className="grid gap-3 border-t border-line px-5 py-4">
              <WarehouseFields w={w} />
            </ActionForm>
            {w.id !== MAIN_WAREHOUSE_ID && (
              <div className="border-t border-line px-5 py-4">
                <DeleteButton action={deleteWarehouse} id={w.id} label="Delete warehouse" confirm={`Delete the warehouse ${w.code} (${w.name})? This can't be undone.`} hint="Only a warehouse that has never held stock or sent / received a transfer can be deleted." />
              </div>
            )}
          </details>
        ))}
      </section>

      <section className="card p-5" aria-labelledby="add-h">
        <h2 id="add-h" className="font-bold">Add a warehouse</h2>
        <p className="mb-3 text-sm text-ink-soft">Then receive stock into it (Inventory, purchase orders or production) or transfer stock to it from another warehouse.</p>
        <ActionForm action={saveWarehouse} submitLabel="Add warehouse" resetOnOk className="grid gap-3">
          <WarehouseFields />
        </ActionForm>
      </section>
    </div>
  );
}
