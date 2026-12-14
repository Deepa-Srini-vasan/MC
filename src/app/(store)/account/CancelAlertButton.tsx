"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";

export function CancelAlertButton({ variantId, name }: { variantId: string; name: string }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function cancel() {
    setBusy(true);
    setError(false);
    const r = await fetch("/api/stock-alerts", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) router.refresh();
    else setError(true);
  }
  return (
    <button type="button" onClick={cancel} disabled={busy} className="shrink-0 text-xs font-semibold text-leaf-700 underline disabled:opacity-50" aria-label={t("account.alerts.cancelAria", { name })}>
      {busy ? t("account.alerts.cancelling") : error ? t("common.retry") : t("account.alerts.cancel")}
    </button>
  );
}
