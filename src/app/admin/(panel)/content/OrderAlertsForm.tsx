"use client";

import { useServerForm } from "@/components/useServerForm";
import { saveOrderAlerts } from "../../setupActions";

type Values = { on: boolean; phones: string[]; emails: string[] };

export function OrderAlertsForm({ values }: { values: Values }) {
  const [state, onSubmit, pending] = useServerForm(saveOrderAlerts);
  return (
    <form onSubmit={onSubmit} method="post" className="card grid gap-4 p-5" id="order-alerts">
      <h2 className="font-bold">New-order alerts</h2>
      <p className="-mt-2 text-sm text-ink-soft">
        A WhatsApp and email to your team each time an order is placed: straight away for orders with nothing to pay online, and once the online payment arrives for the rest.
        Orders you enter in the admin yourself are not alerted. The message has the order number, amount, payment, item count and town, with a link to the order.
      </p>
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" name="on" defaultChecked={values.on} className="h-4 w-4 accent-leaf-700" />
        Send new-order alerts
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="oa-phones" className="label">WhatsApp numbers (one per line, up to 5)</label>
          <textarea id="oa-phones" name="phones" defaultValue={values.phones.join("\n")} rows={3} className="input tnum" placeholder="98765 43210" />
          <p className="mt-1 text-xs text-ink-soft">Use staff mobiles. Not the store&rsquo;s WhatsApp Business API number: it can&rsquo;t message itself.</p>
        </div>
        <div>
          <label htmlFor="oa-emails" className="label">Emails (one per line, up to 5)</label>
          <textarea id="oa-emails" name="emails" defaultValue={values.emails.join("\n")} rows={3} className="input" placeholder="orders@example.com" />
        </div>
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
      {state?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save alerts"}</button>
        <button className="btn-ghost" name="test" value="1" disabled={pending}>Save and send a test</button>
      </div>
    </form>
  );
}
