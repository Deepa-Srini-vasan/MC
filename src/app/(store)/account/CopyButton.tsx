"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const t = useT();
  return (
    <button
      type="button"
      className="btn-ghost py-1.5"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { window.prompt(t("account.copy.prompt"), text); }
      }}
    >
      {done ? t("account.copy.copied") : t("account.copy.copyInvite")}
    </button>
  );
}
