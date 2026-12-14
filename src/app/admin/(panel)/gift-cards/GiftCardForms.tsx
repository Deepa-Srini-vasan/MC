"use client";

import { useServerForm } from "@/components/useServerForm";
import { adjustWallet, cancelCard, issueGoodwill, resendCard } from "../../giftCardActions";

type State = { error?: string; ok?: string; code?: string } | undefined;

function Msg({ state }: { state?: State }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>;
  if (state?.ok) return <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>;
  return null;
}

export function GoodwillForm() {
  const [state, onSubmit, pending] = useServerForm(issueGoodwill);
  return (
    <div className="grid gap-3">
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" key={state?.ok}>
        <div><label htmlFor="gw-amt" className="label">Amount (₹100–₹10,000)</label><input id="gw-amt" name="amount" type="number" min={100} max={10000} step={1} className="input tnum" required /></div>
        <div><label htmlFor="gw-name" className="label">Recipient name</label><input id="gw-name" name="recipientName" className="input" required minLength={2} maxLength={60} /></div>
        <div><label htmlFor="gw-phone" className="label">Recipient WhatsApp number</label><input id="gw-phone" name="recipientPhone" inputMode="numeric" className="input tnum" required pattern="[6-9][0-9]{9}" maxLength={10} title="10-digit mobile number" /></div>
        <div><label htmlFor="gw-reason" className="label">Reason (staff only)</label><input id="gw-reason" name="reason" className="input" required minLength={5} maxLength={200} placeholder="e.g. Damaged parcel on NFZ-100123" /></div>
        <div className="sm:col-span-2"><label htmlFor="gw-msg" className="label">Message to the customer (optional)</label><input id="gw-msg" name="message" className="input" maxLength={200} placeholder="Sorry about your last order. This one's on us." /></div>
        <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Sending…" : "Issue and send on WhatsApp"}</button>
      </form>
      <Msg state={state} />
      {state?.code && (
        <p className="rounded-lg border border-dashed border-leaf-500 bg-leaf-50 px-3 py-2 text-sm">
          Code (shown once, only if the customer needs it read out): <b className="select-all font-mono tracking-wider">{state.code}</b>
        </p>
      )}
    </div>
  );
}

export function ResendForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(resendCard);
  return (
    <form onSubmit={onSubmit} className="grid gap-1">
      <input type="hidden" name="id" value={id} />
      <button className="btn-ghost px-3 py-1 text-xs" disabled={pending} title="Sends a new code; the old one stops working">{pending ? "Sending…" : "Resend (new code)"}</button>
      <Msg state={state} />
    </form>
  );
}

export function CancelForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(cancelCard);
  if (state?.ok) return <Msg state={state} />;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-semibold text-red-700">Cancel…</summary>
      <form onSubmit={onSubmit} className="mt-2 grid gap-1">
        <input type="hidden" name="id" value={id} />
        <label htmlFor={`cn-${id}`} className="sr-only">Refund note</label>
        <input id={`cn-${id}`} name="note" className="input py-1.5 text-xs" required minLength={5} maxLength={200} placeholder="Refund note, e.g. Buyer asked to cancel" />
        <button className="btn-ghost px-3 py-1 text-xs text-red-700" disabled={pending}>{pending ? "Cancelling…" : "Cancel gift card"}</button>
        <Msg state={state} />
      </form>
    </details>
  );
}

export function WalletAdjustForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(adjustWallet);
  return (
    <form onSubmit={onSubmit} className="grid gap-2" key={state?.ok}>
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-2 sm:grid-cols-[8rem_7rem_1fr] sm:items-end">
        <div>
          <label htmlFor="w-dir" className="label">Action</label>
          <select id="w-dir" name="direction" className="input" defaultValue="credit"><option value="credit">Add</option><option value="debit">Take away</option></select>
        </div>
        <div><label htmlFor="w-amt" className="label">Amount (₹)</label><input id="w-amt" name="amount" type="number" min={1} step="0.01" className="input tnum" required /></div>
        <div><label htmlFor="w-reason" className="label">Reason</label><input id="w-reason" name="reason" className="input" required minLength={5} maxLength={200} placeholder="e.g. Goodwill for late delivery" /></div>
      </div>
      <button className="btn-ghost justify-self-start" disabled={pending}>{pending ? "Saving…" : "Adjust wallet"}</button>
      <Msg state={state} />
    </form>
  );
}
