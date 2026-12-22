import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { usedSince } from "@/lib/orders/packaging";
import { daysOfCover, stockState } from "@/lib/orders/packagingRules";
import { adjustPackaging, receivePackaging, saveMaterial } from "../../packagingActions";
import { pageGuard } from "../guard";
import { InvForm } from "../inventory/InvForm";
import { PKG_STATE_PILL } from "./pills";
import { deletePackagingMaterial } from "../../deleteActions";
import { RowActions } from "../RowActions";
import { switchPackaging } from "../../switchActions";

export const metadata = { title: "Packaging" };


export default async function Packaging() {
  await pageGuard("inventory");
  const [materials, used] = await Promise.all([
    db.packagingMaterial.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { uses: true } } } }),
    usedSince(30),
  ]);
  const value = materials.reduce((s, m) => s + (m.costPaise ?? 0) * Math.max(0, m.onHand), 0);
  const needAction = materials.filter((m) => m.isActive && stockState(m) !== "ok").length;

  return (
    <div className="grid max-w-6xl gap-6">
      <div>
        <Link href="/admin/inventory" className="text-sm text-leaf-700 underline">← Inventory</Link>
        <h1 className="page-title">Packaging</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Pouches, boxes, tape, labels and cards. When an order is packed, what it uses comes off stock automatically: the amount per pack set on each material,
          plus its per-parcel amount. Low materials are included in the daily stock alert.
        </p>
      </div>
      {materials.length > 0 && (
        <p className="text-sm text-ink-soft">
          {materials.filter((m) => m.isActive).length} material{materials.length === 1 ? "" : "s"} · {needAction ? <b className="text-red-700">{needAction} need restocking</b> : "all above their alert level"}
          {value > 0 && <> · stock value {rupees(value)}</>}
        </p>
      )}

      {materials.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <caption className="sr-only">Packaging materials</caption>
            <thead className="text-left text-xs uppercase text-ink-soft">
              <tr>
                <th scope="col" className="px-5 py-2">Material</th><th scope="col" className="text-right">On hand</th><th scope="col" className="text-right">Used, 30 days</th>
                <th scope="col" className="text-right">Lasts</th><th scope="col" className="px-3">Receive</th><th scope="col" className="px-5">Count</th><th scope="col" className="row-actions px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {materials.map((m) => {
                const st = PKG_STATE_PILL[stockState(m)];
                const u = used.get(m.id) ?? 0;
                const cover = daysOfCover(m.onHand, u);
                return (
                  <tr key={m.id} className={`align-top ${m.isActive ? "" : "text-ink-soft"}`}>
                    <td className="px-5 py-2">
                      <Link href={`/admin/packaging/${m.id}`} className="font-semibold text-leaf-700 underline">{m.name}</Link>
                      {!m.isActive && <span className="pill ml-2 bg-line text-ink-soft">Off</span>}
                      <span className="block text-xs text-ink-soft">
                        {m._count.uses ? `used by ${m._count.uses} pack size${m._count.uses === 1 ? "" : "s"}` : "no pack sizes"}{m.perOrder ? ` · ${m.perOrder} per parcel` : ""} · alert at {m.reorderAt}
                        {m.costPaise ? ` · ${rupees(m.costPaise, { decimals: true })}/${m.unit}` : ""}
                      </span>
                    </td>
                    <td className="tnum py-2 text-right"><span className="font-semibold">{m.onHand}</span> {m.unit} <span className={`pill ml-1 ${st.cls}`}>{st.label}</span></td>
                    <td className="tnum py-2 text-right">{u}</td>
                    <td className="tnum py-2 text-right">{cover === null ? <span className="text-ink-faint">—</span> : `${cover} day${cover === 1 ? "" : "s"}`}</td>
                    <td className="px-3 py-2">
                      <InvForm action={receivePackaging} submitLabel="Add" buttonClass="text-xs font-semibold text-leaf-700 underline" resetOnOk className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={m.id} />
                        <label className="sr-only" htmlFor={`r-${m.id}`}>Units of {m.name} received</label>
                        <input id={`r-${m.id}`} name="qty" type="number" min={1} placeholder="Qty" className="input tnum w-20 py-1" required />
                        <label className="sr-only" htmlFor={`rn-${m.id}`}>Note</label>
                        <input id={`rn-${m.id}`} name="note" maxLength={300} placeholder="Supplier / bill" className="input w-32 py-1" />
                      </InvForm>
                    </td>
                    <td className="px-5 py-2">
                      <InvForm action={adjustPackaging} submitLabel="Set" buttonClass="text-xs font-semibold text-leaf-700 underline" className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={m.id} />
                        <label className="sr-only" htmlFor={`c-${m.id}`}>Counted stock of {m.name}</label>
                        <input id={`c-${m.id}`} name="count" type="number" min={0} defaultValue={Math.max(0, m.onHand)} className="input tnum w-20 py-1" required />
                        <label className="sr-only" htmlFor={`cr-${m.id}`}>Reason</label>
                        <select id={`cr-${m.id}`} name="reason" className="input w-44 py-1" defaultValue="ADJUST">
                          <option value="ADJUST">Count</option>
                          <option value="DAMAGE">Damaged / wasted</option>
                        </select>
                      </InvForm>
                    </td>
                    <td className="row-actions px-4 py-2"><RowActions label={m.name} edit={`/admin/packaging/${m.id}`} toggle={{ action: switchPackaging, id: m.id, on: m.isActive }} del={{ action: deletePackagingMaterial, id: m.id, confirm: `Delete “${m.name}”? This can't be undone.` }} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <section className="card p-5" aria-labelledby="add-h">
        <h2 id="add-h" className="font-bold">Add a material</h2>
        <p className="mb-3 text-sm text-ink-soft">Then open it to say which pack sizes use it and how many per pack.</p>
        <InvForm action={saveMaterial} submitLabel="Add material" buttonClass="btn-primary self-end" className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2"><label className="label" htmlFor="n">Name</label><input id="n" name="name" required maxLength={60} placeholder="Printed pouch 200 g" className="input" /></div>
          <div><label className="label" htmlFor="u">Unit</label><input id="u" name="unit" maxLength={12} placeholder="pcs" className="input" /></div>
          <div><label className="label" htmlFor="o">Opening stock</label><input id="o" name="onHand" type="number" min={0} className="input tnum" /></div>
          <div><label className="label" htmlFor="ra">Alert at</label><input id="ra" name="reorderAt" type="number" min={0} className="input tnum" /></div>
          <div><label className="label" htmlFor="po">Per parcel <span className="font-normal normal-case">(box, tape, card)</span></label><input id="po" name="perOrder" type="number" min={0} max={1000} className="input tnum" placeholder="0" /></div>
          <div><label className="label" htmlFor="co">Cost per unit ₹ <span className="font-normal normal-case">(optional)</span></label><input id="co" name="cost" type="number" min={0} step="0.01" className="input tnum" /></div>
        </InvForm>
      </section>
    </div>
  );
}
