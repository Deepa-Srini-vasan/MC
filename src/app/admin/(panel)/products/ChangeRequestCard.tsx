import Link from "next/link";
import { CHANGE_STATUS, PRODUCT_FIELDS, VARIANT_FIELDS, showValue, staleFields, type Changes } from "@/lib/catalog/productApprovalRules";
import { parseChanges } from "@/lib/catalog/productApproval";
import { decideProductChange } from "../../productApprovalActions";
import { ActionForm } from "../suppliers/ActionForm";

export type ChangeRow = {
  id: string; status: string; changes: string; before: string; submittedBy: string; submittedAt: Date; decidedBy: string | null; decidedAt: Date | null; note: string | null;
  variantId: string | null;
  product: { id: string; name: string; slug: string; isActive: boolean; current: Record<string, unknown> };
  variant?: { label: string; sku: string; current: Record<string, unknown> } | null;
};

const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

/** One change request with its before → after table and the reviewer's buttons. */
export function ChangeRequestCard({ c, me, isAdmin, categories, showProduct = true }: { c: ChangeRow; me: string; isAdmin: boolean; categories: Record<string, string>; showProduct?: boolean }) {
  const changes: Changes = parseChanges(c.changes);
  const before: Changes = parseChanges(c.before);
  const fields = c.variantId ? VARIANT_FIELDS : PRODUCT_FIELDS;
  const st = CHANGE_STATUS[c.status as keyof typeof CHANGE_STATUS] ?? CHANGE_STATUS.PENDING;
  const pending = c.status === "PENDING";
  const stale = pending ? staleFields(c.variant ? c.variant.current : c.product.current, before) : [];
  const goingLive = changes.isActive === true;
  return (
    <article className="card grid gap-3 p-5 text-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          {showProduct && <Link href={`/admin/products/${c.product.id}`} className="font-bold text-leaf-700 underline">{c.product.name}</Link>}
          {c.variant && <span className={showProduct ? "ml-1" : "font-bold"}>{showProduct ? "· " : ""}{c.variant.label} ({c.variant.sku})</span>}
          {!showProduct && !c.variant && <span className="font-bold">Product details</span>}
          <span className="block text-xs text-ink-soft">Asked by {c.submittedBy} · {when(c.submittedAt)}{c.decidedAt && ` · ${st.label.toLowerCase()} by ${c.decidedBy} ${when(c.decidedAt)}`}</span>
        </div>
        <span className={`pill ${st.cls}`}>{st.label}</span>
      </header>
      {goingLive && Object.keys(changes).length === 1 ? (
        <p>
          Make {c.variant ? "this pack size available to buy" : "this product live on the store"}.{" "}
          {!c.variant && <Link href={`/p/${c.product.slug}?preview=1`} target="_blank" className="text-leaf-700 underline">Check the page first ↗</Link>}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <caption className="sr-only">Requested changes</caption>
            <thead className="text-xs uppercase text-ink-soft"><tr><th scope="col" className="w-40 py-1">What</th><th scope="col">Now</th><th scope="col">Asked for</th></tr></thead>
            <tbody className="divide-y divide-line align-top">
              {Object.keys(changes).map((k) => (
                <tr key={k}>
                  <th scope="row" className="py-1.5 pr-3 font-medium">{fields[k] ?? k}{stale.includes(k) && <span className="block text-xs font-normal text-red-700">changed since asked</span>}</th>
                  <td className="whitespace-pre-line py-1.5 pr-3 text-ink-soft">{k === "imageUrl" && before[k] ? <PhotoThumb src={String(before[k])} /> : showValue(k, before[k] ?? null, { category: categories })}</td>
                  <td className="whitespace-pre-line py-1.5">{k === "imageUrl" && changes[k] ? <PhotoThumb src={String(changes[k])} /> : showValue(k, changes[k], { category: categories })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {stale.length > 0 && <p className="text-xs text-red-700">Someone changed {stale.length === 1 ? "this" : "these"} after the request was made. Approving puts the requested value in its place.</p>}
      {c.note && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800">Reason: {c.note}</p>}
      {pending && (
        <div className="flex flex-wrap items-start gap-4">
          {isAdmin && (
            <>
              <ActionForm action={decideProductChange} submitLabel="Approve" pendingLabel="Approving…" className="grid gap-1">
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="approve" />
              </ActionForm>
              <ActionForm action={decideProductChange} submitLabel="Reject" pendingLabel="Rejecting…" buttonClass="btn-ghost" className="flex flex-wrap items-start gap-2">
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="reject" />
                <label className="sr-only" htmlFor={`why-${c.id}`}>Reason for rejecting</label>
                <input id={`why-${c.id}`} name="note" required minLength={3} maxLength={300} placeholder="Why (the person who asked sees this)" className="input w-72 py-1.5" />
              </ActionForm>
            </>
          )}
          {c.submittedBy === me && (
            <ActionForm action={decideProductChange} submitLabel="Withdraw request" pendingLabel="Withdrawing…" buttonClass="text-sm text-ink-soft underline" className="grid gap-1">
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="withdraw" />
            </ActionForm>
          )}
          {!isAdmin && c.submittedBy !== me && <p className="text-xs text-ink-soft">An admin will review this.</p>}
        </div>
      )}
    </article>
  );
}

function PhotoThumb({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="h-20 w-20 rounded-lg border border-line object-cover" />;
}
