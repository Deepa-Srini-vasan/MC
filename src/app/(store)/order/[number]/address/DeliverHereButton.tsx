"use client";

import { useServerForm } from "@/components/useServerForm";
import { useT } from "@/i18n/client";
import { changeMyOrderAddress } from "../selfActions";

/** "Deliver here" for one saved address; shows the reason when the address can't be used. */
export function DeliverHereButton({ number, addressId }: { number: string; addressId: string }) {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(changeMyOrderAddress);
  return (
    <form onSubmit={onSubmit} method="post" className="grid justify-items-end gap-1">
      <input type="hidden" name="number" value={number} />
      <input type="hidden" name="addressId" value={addressId} />
      <button className="btn-primary px-4 py-1.5" disabled={pending}>{pending ? t("order.self.saving") : t("order.self.deliverHere")}</button>
      {state?.error && <p className="max-w-xs rounded-2xl bg-red-50 px-3 py-1.5 text-xs text-red-800" role="alert">{state.error}</p>}
    </form>
  );
}
