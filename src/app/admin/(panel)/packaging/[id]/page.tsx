import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { PACKAGING_REASON, stockState } from "@/lib/orders/packagingRules";
import { saveMaterial, setPackagingUse } from "../../../packagingActions";
import { pageGuard } from "../../guard";
import { DeleteButton } from "../../DeleteButton";
import { deletePackagingMaterial } from "../../../deleteActions";
import { InvForm } from "../../inventory/InvForm";
import { PKG_STATE_PILL } from "../pills";

export const metadata = { title: "Packaging material" };

const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function MaterialPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await pageGuard("inventory");
  const { id } = await params;
  const { created } = await searchParams;
  const m = await db.packagingMaterial.findUnique({
    where: { id },
    include: { movements: { orderBy: { createdAt: "desc" }, take: 100 } },
  });
  if (!m) notFound();
  const [uses, variants] = await Promise.all([
    db.packagingUse.findMany({ where: { materialId: id } }),
    db.variant.findMany({ orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }], select: { id: true, label: true, sku: true, isActive: true, product: { select: { name: true } } } }),
  ]);
  const vName = new Map(variants.map((v) => [v.id, `${v.product.name} · ${v.label}`]));
  const used = new Map(uses.map((u) => [u.variantId, u.qtyPerUnit]));
  const orderIds = [...new Set(m.movements.map((x) => x.orderId).filter((x): x is string => !!x))];
  const orders = orderIds.length ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : [];
  const orderNo = new Map(orders.map((o) => [o.id, o.number]));
  const st = PKG_STATE_PILL[stockState(m)];

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href="/admin/packaging" className="text-sm text-leaf-700 underline">← Packaging</Link>
        <h1 className="flex flex-wrap items-center gap-2 page-title">{m.name} <span className={`pill text-sm ${st.cls}`}>{m.onHand} {m.unit} · {st.label}</span></h1>
      </div>
      {created && <p role="status" className="text-sm text-leaf-700">Material added. Now choose which pack sizes use it below, or set a per-parcel amount.</p>}

      <section className="card p-5" aria-labelledby="uses-h">
        <h2 id="uses-h" className="font-bold">Used per pack</h2>
        <p className="mb-3 text-sm text-ink-soft">How many {m.unit} one pack uses. {m.perOrder ? `Plus ${m.perOrder} ${m.unit} per parcel, whatever is inside.` : ""}</p>
        {uses.length > 0 && (
          <ul className="mb-3 grid gap-1 text-sm">
            {uses.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{vName.get(u.variantId) ?? "Removed pack size"}: <b className="tnum">{u.qtyPerUnit}</b> {m.unit} per pack</span>
                <InvForm action={setPackagingUse} submitLabel="Remove" buttonClass="text-xs text-red-700 underline" className="flex items-center gap-2">
                  <input type="hidden" name="materialId" value={m.id} /><input type="hidden" name="variantId" value={u.variantId} /><input type="hidden" name="qtyPerUnit" value="0" />
                </InvForm>
              </li>
            ))}
          </ul>
        )}
        <InvForm action={setPackagingUse} submitLabel="Save" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="materialId" value={m.id} />
          <div className="grow"><label className="label" htmlFor="v">Pack size</label>
            <select id="v" name="variantId" required className="input" defaultValue="">
              <option value="" disabled>Choose…</option>
              {variants.map((v) => <option key={v.id} value={v.id}>{v.product.name} · {v.label} ({v.sku}){used.has(v.id) ? ` — now ${used.get(v.id)}` : ""}{v.isActive ? "" : " (off sale)"}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="q">Per pack</label><input id="q" name="qtyPerUnit" type="number" min={0} max={1000} defaultValue={1} required className="input tnum w-24" /></div>
        </InvForm>
      </section>

      <details className="card">
        <summary className="cursor-pointer px-5 py-3 font-bold">Edit material</summary>
        <InvForm action={saveMaterial} submitLabel="Save" className="grid gap-3 border-t border-line px-5 py-4 sm:grid-cols-3">
          <input type="hidden" name="id" value={m.id} />
          <div className="sm:col-span-2"><label className="label" htmlFor="n">Name</label><input id="n" name="name" required maxLength={60} defaultValue={m.name} className="input" /></div>
          <div><label className="label" htmlFor="u">Unit</label><input id="u" name="unit" maxLength={12} defaultValue={m.unit} className="input" /></div>
          <div><label className="label" htmlFor="ra">Alert at</label><input id="ra" name="reorderAt" type="number" min={0} defaultValue={m.reorderAt} className="input tnum" /></div>
          <div><label className="label" htmlFor="po">Per parcel</label><input id="po" name="perOrder" type="number" min={0} max={1000} defaultValue={m.perOrder} className="input tnum" /></div>
          <div><label className="label" htmlFor="co">Cost per unit ₹</label><input id="co" name="cost" type="number" min={0} step="0.01" defaultValue={m.costPaise ? (m.costPaise / 100).toFixed(2) : ""} className="input tnum" /></div>
          <div><label className="label" htmlFor="so">Order</label><input id="so" name="sortOrder" type="number" min={0} max={999} defaultValue={m.sortOrder} className="input tnum" /></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="isActive" defaultChecked={m.isActive} /> In use (switched off: packing no longer takes it off stock)</label>
        </InvForm>
        <div className="border-t border-line px-5 py-4">
          <DeleteButton action={deletePackagingMaterial} id={m.id} label="Delete material" confirm={`Delete the packaging material “${m.name}”? This can't be undone.`} hint="Only a material with no stock history can be deleted. One that has been received or used can be switched off instead." />
        </div>
      </details>

      <section className="card overflow-x-auto" aria-labelledby="hist-h">
        <h2 id="hist-h" className="border-b border-line px-5 py-3 font-bold">History</h2>
        {m.movements.length === 0 ? <p className="px-5 py-3 text-sm text-ink-soft">No changes yet.</p> : (
          <table className="w-full text-sm">
            <caption className="sr-only">Stock changes for {m.name}</caption>
            <tbody className="divide-y divide-line">
              {m.movements.map((x) => {
                const r = PACKAGING_REASON[x.reason as keyof typeof PACKAGING_REASON] ?? { label: x.reason, cls: "bg-line" };
                return (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap px-5 py-2 text-xs text-ink-soft">{when(x.createdAt)}</td>
                    <td className="py-2"><span className={`pill ${r.cls}`}>{r.label}</span></td>
                    <td className={`tnum py-2 text-right font-semibold ${x.qty < 0 ? "text-red-700" : "text-leaf-700"}`}>{x.qty > 0 ? "+" : ""}{x.qty}</td>
                    <td className="px-5 py-2 text-xs">
                      {x.orderId && <Link href={`/admin/orders/${x.orderId}`} className="font-mono underline">{orderNo.get(x.orderId) ?? "order"}</Link>}
                      {x.note && <span className="text-ink-soft"> {x.note}</span>}
                      <span className="text-ink-faint"> · {x.actor}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
