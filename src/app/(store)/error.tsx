"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/components/reportClientError";
import { useT } from "@/i18n/client";

export default function StoreError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError(error, "store"), [error]);
  const t = useT();
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <div className="card px-6 py-12">
        <p className="text-5xl" aria-hidden>🌾</p>
        <h1 className="mt-4 font-display text-3xl text-leaf-800">{t("header.error.title")}</h1>
        <p className="mt-3 text-ink-soft">
          {t("header.error.body")}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={reset} className="btn-primary">{t("common.retry")}</button>
          <Link href="/" className="btn-ghost">{t("header.error.home")}</Link>
        </div>
        {error.digest && <p className="mt-6 text-xs text-ink-soft">{t("header.error.reference", { ref: error.digest })}</p>}
      </div>
    </div>
  );
}
