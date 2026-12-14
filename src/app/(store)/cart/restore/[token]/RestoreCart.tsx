"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useCart } from "@/components/cart";
import { useT } from "@/i18n/client";

export function RestoreCart({ token }: { token: string }) {
  const { replace, ready } = useCart();
  const t = useT();
  const router = useRouter();
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (!ready) return;
    fetch(`/api/cart/restore?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j.lines) && j.lines.length) {
          replace(j.lines);
          router.replace("/checkout");
        } else setEmpty(true);
      })
      .catch(() => setEmpty(true));
  }, [ready, token, replace, router]);

  return empty ? (
    <div className="card grid justify-items-center gap-3 p-8 text-center">
      <p className="font-semibold">{t("cart.restore.empty")}</p>
      <Link href="/c/all" className="btn-primary">{t("cart.shopAll")}</Link>
    </div>
  ) : (
    <p className="text-ink-soft">{t("cart.restore.loading")}</p>
  );
}
