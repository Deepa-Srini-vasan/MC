import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { splitMergeOptions } from "@/lib/orders/orderSplit";
import { mergeOrdersAction, splitOrderAction } from "../../../orderSplitActions";
import { ActionForm } from "../ActionForm";

/** Split this order in two, or merge other open COD orders of the same customer into it (src/lib/orders/orderSplit.ts). */
export async function SplitMergeCard({ orderId }: { orderId: string }) {
  const opt = await splitMergeOptions(orderId);
  if (!opt) return null;
  const canSplit = !opt.splitProblem;
  const canMerge = !opt.mergeProblem && opt.candidates.length > 0;
  if (!canSplit && !canMerge) return null;
  return (
    <section className="card grid gap-3 p-5 text-sm" aria-labelledby="split-h">
      <h2 id="split-h" className="font-bold">Split or merge</h2>
      {canSplit && (
        <details>
          <summary className="cursor-pointer font-semibold text-leaf-700">Split this order</summary>
          <ActionForm action={splitOrderAction} submitLabel="Move to a new order" pendingLabel="Splitting…" className="mt-2 grid gap-2">
            <input type="hidden" name="id" value={orderId} />
            <p className="text-xs text-ink-soft">The units you choose move to a new order with their share of discounts and payment. Shipping and COD charges stay here.</p>
            <ul className="grid gap-2">
              {opt.items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">{i.name} <span className="text-ink-soft">× {i.qty}</span>{i.locked && <span className="block text-xs text-ink-soft">{i.locked}: stays here</span>}</span>
                  {!i.locked && (
                    <>
                      <label className="sr-only" htmlFor={`mv-${i.id}`}>Units of {i.name} to move</label>
                      <input id={`mv-${i.id}`} name={`move_${i.id}`} type="number" min={0} max={i.qty} placeholder="0" className="input tnum w-20 py-1" />
                    </>
                  )}
                </li>
              ))}
            </ul>
          </ActionForm>
        </details>
      )}
      {canMerge && (
        <details>
          <summary className="cursor-pointer font-semibold text-leaf-700">Merge with another order ({opt.candidates.length})</summary>
          <ActionForm action={mergeOrdersAction} submitLabel="Merge into one order" pendingLabel="Merging…" className="mt-2 grid gap-2">
            <input type="hidden" name="id" value={orderId} />
            <p className="text-xs text-ink-soft">Open cash-on-delivery orders from this customer to the same address. Everything moves to the oldest order; the others close as &ldquo;merged&rdquo;.</p>
            <ul className="grid gap-1">
              {opt.candidates.map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={`merge_${c.id}`} />
                    <Link href={`/admin/orders/${c.id}`} className="font-mono underline">{c.number}</Link>
                    <span className="text-ink-soft">{c.items} item{c.items === 1 ? "" : "s"} · {rupees(c.totalPaise)}</span>
                  </label>
                </li>
              ))}
            </ul>
            <label className="flex items-start gap-2"><input type="checkbox" name="waive" defaultChecked className="mt-1" /> <span>Waive the extra shipping and COD fees (keep only the highest of each)</span></label>
          </ActionForm>
        </details>
      )}
    </section>
  );
}
