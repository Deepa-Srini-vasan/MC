"use client";

import { useT } from "@/i18n/client";

export function RetryButton() {
  const t = useT();
  return <button type="button" onClick={() => window.location.reload()} className="btn-primary px-7 py-3">{t("common.retry")}</button>;
}
