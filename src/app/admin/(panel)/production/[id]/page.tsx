import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { fmtDay, todayIst } from "@/lib/inventory/purchasing";
import { OPEN_RUN_STATUSES, RUN_PILL, RUN_STATUS_LABEL, defaultBatchNo } from "@/lib/inventory/production";
import { receiveProduction, setProductionRunStatus } from "../../../productionActions";
import { ActionForm } from "../../suppliers/ActionForm";
import { pageGuard } from "../../guard";
import { DeleteButton } from "../../DeleteButton";
import { deleteProductionRun } from "../../../deleteActions";
import { listWarehouses } from "@/lib/inventory/warehouses";

export const metadata = { title: "Production run" };

export default async function ProductionRunPage({ params }: { params: Promise<{ id: string }> }) {
  await pageGuard("inventory");
  const { id } = await params;
  const warehouses = await listWarehouses({ activeOnly: true });
  const run = await db.productionRun.findUnique({
    where: { id },
    include: {
      items: {
        orderBy: { variant: { product: { name: "asc" } } },
        include: {
          variant: { select: { sku: true, label: true, costPaise: true, product: { select: { id: true, name: true, shelfLifeDays: true } } } },
          batches: { select: { id: true, batchNo: true, mfgDate: true, expiryDate: true, qtyReceived: true }, orderBy: { createdAt: "asc" } },
        },
      },
    },
  });
  if (!run) notFound();
  const open = OPEN_RUN_STATUSES.includes(run.status);
  const planned = run.items.reduce((t, i) => t + i.plannedQty, 0);
  const made = run.items.reduce((t, i) => t + i.producedQty, 0);
  const today = todayIst();
  const status = (to: string, label: string, cls = "btn-ghost", confirmText?: string) => (
    <ActionForm action={setProductionRunStatus} submitLabel={label} pendingLabel="Saving…" className="flex flex-wrap items-center gap-2" buttonClass={cls} confirmText={confirmText}>
      <input type="hidden" name="id" value={run.id} />
      <input type="hidden" name="status" value={to} />
    </ActionForm>
  );

  return (
    <div className="grid gap-5">
      <Link href="/admin/production" className="text-sm text-leaf-700 hover:underline">← Production planning</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="flex flex-wrap items-center gap-3 page-title">
            {run.number} <span className={`pill text-sm ${RUN_PILL[run.status]}`}>{RUN_STATUS_LABEL[run.status]}</span>
          </h1>
          <p className="text-sm text-ink-soft">
            Planned {fmtDay(run.createdAt)}{run.plannedFor ? ` for ${fmtDay(run.plannedFor)}` : ""} · {made.toLocaleString("en-IN")} of {planned.toLocaleString("en-IN")} units made
            {run.doneAt ? ` · done ${fmtDay(run.doneAt)}` : ""}
          </p>
          {run.notes && <p className="text-sm">{run.notes}</p>}
        </div>
        {open && (
          <div className="flex flex-wrap items-start gap-2">
            {run.status === "PLANNED" && status("IN_PRODUCTION", "Start production", "btn-primary")}
            {made > 0 && status("DONE", "Mark done", "btn-ghost", "Mark this run done? Lines not fully made stay short; the plan will suggest them again.")}
            {made === 0 && status("CANCELLED", "Cancel run", "btn-ghost", "Cancel this production run?")}
          </div>
        )}
        {made === 0 && (run.status === "PLANNED" || run.status === "CANCELLED") && (
          <DeleteButton action={deleteProductionRun} id={run.id} label="Delete run" confirm={`Delete production run ${run.number}? This can't be undone.`} />
        )}
      </div>

      <div className="grid gap-4">
        {run.items.map((i) => {
          const left = Math.max(0, i.plannedQty - i.producedQty);
          const v = i.variant;
          return (
            <section key={i.id} className="card grid gap-3 p-4" aria-labelledby={`h-${i.id}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={`h-${i.id}`} className="font-bold">
                  <Link href={`/admin/products/${v.product.id}`} className="hover:underline">{v.product.name}</Link>
                  <span className="ml-2 text-sm font-normal text-ink-soft">{v.label} · {v.sku}</span>
                </h2>
                <p className={`tnum text-sm ${left === 0 ? "font-semibold text-leaf-700" : ""}`}>{i.producedQty.toLocaleString("en-IN")} / {i.plannedQty.toLocaleString("en-IN")} made{left === 0 ? " ✓" : ""}</p>
              </div>
              {i.batches.length > 0 && (
                <ul className="grid gap-1 text-sm">
                  {i.batches.map((b) => (
                    <li key={b.id} className="tnum text-ink-soft">
                      Batch <Link href={`/admin/inventory/recall?q=${encodeURIComponent(b.batchNo)}`} className="font-semibold text-ink hover:underline">{b.batchNo}</Link>: {b.qtyReceived} units, made {fmtDay(b.mfgDate)}, best before {fmtDay(b.expiryDate)}
                    </li>
                  ))}
                </ul>
              )}
              {open && (
                <ActionForm action={receiveProduction} submitLabel="Receive into stock" pendingLabel="Receiving…" className="flex flex-wrap items-end gap-3" resetOnOk>
                  <input type="hidden" name="itemId" value={i.id} />
                  {warehouses.length > 1 && (
                    <div className="grid gap-1">
                      <label htmlFor={`w-${i.id}`} className="label">Into</label>
                      <select id={`w-${i.id}`} name="warehouseId" defaultValue={warehouses[0].id} className="input">
                        {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
                      </select>
                    </div>
                  )}
                  <div className="grid gap-1">
                    <label htmlFor={`q-${i.id}`} className="label">Packs made</label>
                    <input id={`q-${i.id}`} name="qty" type="number" min={1} step={1} required inputMode="numeric" defaultValue={left || ""} className="input tnum w-28" />
                  </div>
                  <div className="grid gap-1">
                    <label htmlFor={`b-${i.id}`} className="label">Batch number</label>
                    <input id={`b-${i.id}`} name="batchNo" required maxLength={40} defaultValue={defaultBatchNo(run.number, new Date(`${today}T00:00:00Z`)) + (i.batches.length ? `-${i.batches.length + 1}` : "")} className="input w-44 uppercase" />
                  </div>
                  <div className="grid gap-1">
                    <label htmlFor={`m-${i.id}`} className="label">Made on</label>
                    <input id={`m-${i.id}`} name="mfgDate" type="date" required max={today} defaultValue={today} className="input" />
                  </div>
                  <div className="grid gap-1">
                    <label htmlFor={`c-${i.id}`} className="label">Cost per pack ₹ (optional)</label>
                    <input id={`c-${i.id}`} name="cost" inputMode="decimal" defaultValue={v.costPaise ? (v.costPaise / 100).toFixed(2) : ""} className="input tnum w-32" />
                  </div>
                  <p className="basis-full text-xs text-ink-faint">Best before is set to {v.product.shelfLifeDays} days after the made-on date (the product&rsquo;s shelf life).</p>
                </ActionForm>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
