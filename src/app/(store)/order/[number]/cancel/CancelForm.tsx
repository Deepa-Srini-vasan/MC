"use client";

import Link from "next/link";
import { useServerForm } from "@/components/useServerForm";
import { useT } from "@/i18n/client";
import { cancelMyOrder } from "../selfActions";

type Refund = { total: string; wallet: string; hasTotal: boolean; hasWalletPart: boolean; choose: boolean };

export function CancelForm({ number, reasons, refund }: { number: string; reasons: { key: string; label: string }[]; refund: Refund }) {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(cancelMyOrder);
  return (
    <form onSubmit={onSubmit} method="post" className="card grid gap-4 p-5 sm:p-6">
      <input type="hidden" name="number" value={number} />
      <div>
        <label className="label" htmlFor="cancel-reason">{t("order.self.reasonLabel")}</label>
        <select id="cancel-reason" name="reason" className="input" required defaultValue="">
          <option value="" disabled>{t("order.self.reasonPick")}</option>
          {reasons.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="cancel-note">{t("order.self.noteLabel")}</label>
        <textarea id="cancel-note" name="note" className="input min-h-20" maxLength={300} rows={2} />
      </div>
      {refund.hasTotal && refund.choose && (
        <fieldset className="grid gap-2">
          <legend className="label">{t("order.self.refundTitle", { amount: refund.total })}</legend>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line p-3 has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50">
            <input type="radio" name="refundTo" value="WALLET" className="mt-1 accent-leaf-700" required defaultChecked />
            <span><b>{t("order.self.refundWallet")}</b><span className="block text-sm text-ink-soft">{t("order.self.refundWalletHint")}</span></span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line p-3 has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50">
            <input type="radio" name="refundTo" value="ORIGINAL" className="mt-1 accent-leaf-700" required />
            <span><b>{t("order.self.refundOriginal")}</b><span className="block text-sm text-ink-soft">{t("order.self.refundOriginalHint")}</span></span>
          </label>
          {refund.hasWalletPart && <p className="text-xs text-ink-soft">{t("order.self.walletPartNote", { amount: refund.wallet })}</p>}
        </fieldset>
      )}
      {refund.hasTotal && !refund.choose && <p className="rounded-2xl bg-leaf-50 px-4 py-2 text-sm text-leaf-800">{t("order.self.refundWalletOnly", { amount: refund.total })}</p>}
      {state?.error && <p className="rounded-2xl bg-red-50 px-4 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
      <div className="flex flex-wrap gap-3">
        <Link href={`/order/${number}`} className="btn-primary">{t("order.self.keep")}</Link>
        <button className="btn-ghost text-red-700" disabled={pending}>{pending ? t("order.self.cancelling") : t("order.self.confirm")}</button>
      </div>
    </form>
  );
}
