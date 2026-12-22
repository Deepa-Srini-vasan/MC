"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/components/cart";
import { ProductImage } from "@/components/ProductImage";
import { BoxArt } from "./BoxArt";
import { rupees } from "@/lib/core/money";
import { priceBox } from "@/lib/catalog/bundleMath";
import { useT } from "@/i18n/client";
import { describeBoxText } from "./describeBox";
import type { BoxPack } from "@/lib/catalog/bundles";

type B = { id: string; slug: string; name: string; description: string | null; image: string | null; pricing: string; value: number; boxSize: number; maxPerItem: number };

export function BoxBuilder({ bundle, packs, editKey, disabled = false }: { bundle: B; packs: BoxPack[]; editKey: string | null; disabled?: boolean }) {
  const { lines, ready, addBox } = useCart();
  const t = useT();
  const router = useRouter();
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const loaded = useRef(false);

  // Editing a box from the cart: start from its packs (once, when the cart has loaded).
  useEffect(() => {
    if (!ready || loaded.current) return;
    loaded.current = true;
    if (!editKey) return;
    const mine = lines.filter((l) => l.bundleKey === editKey && l.bundleId === bundle.id);
    if (!mine.length) return;
    const next: Record<string, number> = {};
    for (const l of mine) if (packs.some((p) => p.variantId === l.variantId)) next[l.variantId] = (next[l.variantId] ?? 0) + l.qty;
    setPicks(next);
    setEditing(editKey);
  }, [ready, editKey, lines, bundle.id, packs]);

  const byId = useMemo(() => new Map(packs.map((p) => [p.variantId, p])), [packs]);
  const units = Object.values(picks).reduce((s, q) => s + q, 0);
  const sum = Object.entries(picks).reduce((s, [id, q]) => s + (byId.get(id)?.pricePaise ?? 0) * q, 0);
  const complete = units === bundle.boxSize;
  const saving = complete ? priceBox(bundle, sum) : 0;
  const pct = Math.min(100, (units / bundle.boxSize) * 100);
  const capFor = (p: BoxPack) => Math.min(p.stock, bundle.maxPerItem > 0 ? bundle.maxPerItem : bundle.boxSize);

  const change = (p: BoxPack, delta: number) => {
    setPicks((cur) => {
      const q = (cur[p.variantId] ?? 0) + delta;
      const total = Object.values(cur).reduce((s, x) => s + x, 0) + delta;
      if (q < 0 || q > capFor(p) || (delta > 0 && total > bundle.boxSize)) return cur;
      const next = { ...cur };
      if (q === 0) delete next[p.variantId];
      else next[p.variantId] = q;
      return next;
    });
    setStatus("");
  };

  const submit = () => {
    if (!complete || disabled) return;
    addBox(
      bundle.id,
      Object.entries(picks).map(([variantId, qty]) => {
        const p = byId.get(variantId)!;
        return { variantId, qty, info: { name: p.name, variantLabel: p.label, pricePaise: p.pricePaise } };
      }),
      editing,
    );
    setStatus(t(editing ? "boxes.builder.updated" : "boxes.builder.added"));
    setPicks({});
    if (editing) {
      setEditing(null);
      router.replace(`/boxes/${bundle.slug}`, { scroll: false });
    }
  };

  const remaining = bundle.boxSize - units;

  return (
    <div className="grid gap-6">
      <header className="grid items-center gap-5 md:grid-cols-[minmax(0,320px)_1fr]">
        <BoxArt name={bundle.name} image={bundle.image} boxSize={bundle.boxSize} className="max-md:hidden" />
        <div className="grid gap-2">
          <span className="text-xs font-bold uppercase tracking-[.22em] text-grain-700">{t("boxes.builder.kicker")}</span>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">{bundle.name}</h1>
          <span className="justify-self-start -rotate-1 rounded-full bg-candy-500 px-3 py-1 text-sm font-extrabold text-white shadow">{describeBoxText(t, bundle)}</span>
          {bundle.description && <p className="max-w-prose text-ink-soft">{bundle.description}</p>}
          {bundle.maxPerItem > 0 && <p className="text-xs font-semibold text-ink-faint">{t("boxes.list.maxEach", { count: bundle.maxPerItem })}</p>}
          {editing && <p role="status" className="rounded-2xl bg-sky-100 px-3 py-2 text-sm font-semibold">{t("boxes.builder.editing")}</p>}
        </div>
      </header>

      <div className="grid gap-6">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {packs.map((p) => {
            const q = picks[p.variantId] ?? 0;
            const cap = capFor(p);
            const canAdd = !disabled && q < cap && units < bundle.boxSize;
            return (
              <li key={p.variantId} className={`flex flex-col gap-2 rounded-[22px] border-2 bg-white p-2.5 transition ${q > 0 ? "border-mint-400 shadow-[0_8px_20px_-14px_rgba(47,184,138,.9)]" : "border-line"}`}>
                <div className="relative">
                  <ProductImage name={p.name} color={p.imageColor} imageUrl={p.imageUrl} compact />
                  {q > 0 && <span className="absolute right-1.5 top-1.5 rounded-full bg-mint-500 px-2 py-0.5 text-xs font-extrabold text-white shadow">{t("boxes.builder.inBox", { count: q })}</span>}
                </div>
                <div className="grid flex-1 content-start gap-0.5 px-1">
                  <span className="text-sm font-bold leading-snug">{p.name}</span>
                  <span className="text-xs text-ink-soft">{p.label}</span>
                  <span className="tnum text-sm font-bold">{rupees(p.pricePaise)}{p.mrpPaise > p.pricePaise && <s className="ml-1.5 text-xs font-semibold text-ink-faint">{rupees(p.mrpPaise)}</s>}</span>
                  <Link href={`/p/${p.slug}`} className="text-xs font-semibold text-leaf-700 underline-offset-2 hover:underline" aria-label={t("boxes.builder.viewLabel", { name: p.name })}>{t("boxes.builder.view")}</Link>
                </div>
                {q === 0 ? (
                  <button type="button" className="btn-ghost w-full !py-2" disabled={!canAdd} onClick={() => change(p, 1)} aria-label={t("boxes.builder.addOneLabel", { name: p.name, label: p.label })}>
                    + {t("boxes.builder.addOne")}
                  </button>
                ) : (
                  <div className="flex items-center justify-between rounded-full border-2 border-mint-400 bg-mint-100">
                    <button type="button" className="grid h-9 w-10 place-items-center rounded-full text-lg font-bold hover:bg-white/70" onClick={() => change(p, -1)} aria-label={t("boxes.builder.less", { name: p.name })} disabled={disabled}>−</button>
                    <span className="tnum text-sm font-extrabold">{q}</span>
                    <button type="button" className="grid h-9 w-10 place-items-center rounded-full text-lg font-bold hover:bg-white/70 disabled:opacity-40" onClick={() => change(p, 1)} aria-label={t("boxes.builder.more", { name: p.name })} disabled={!canAdd} title={q >= cap ? t("boxes.builder.limit") : undefined}>+</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {/* Progress tray: sticks to the bottom of the screen while the packs scroll by. */}
        <div className="sticky bottom-3 z-20">
          <div className="storybook-card grid gap-3 rounded-[24px] p-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="grid gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="font-display text-lg font-bold" aria-live="polite">
                  {t("boxes.builder.picked", { n: units, size: bundle.boxSize })}
                  <span className="ml-2 text-sm font-semibold text-ink-soft">· {complete ? t("boxes.builder.full") : remaining > 0 ? t("boxes.builder.pickMore", { count: remaining }) : t("boxes.builder.tooMany", { count: -remaining })}</span>
                </p>
                <p className="tnum text-sm">
                  <span className="text-ink-soft">{t("boxes.builder.packsTotal")} </span>
                  {saving > 0 ? <s className="text-ink-faint">{rupees(sum)}</s> : <b>{rupees(sum)}</b>}
                  {saving > 0 && <> · <span className="text-ink-soft">{t("boxes.builder.boxPrice")} </span><b>{rupees(sum - saving)}</b></>}
                </p>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-lilac-100" role="progressbar" aria-valuemin={0} aria-valuemax={bundle.boxSize} aria-valuenow={units} aria-label={t("boxes.builder.slots", { n: units, size: bundle.boxSize })}>
                <div className="h-full rounded-full bg-gradient-to-r from-candy-400 via-grain-500 to-mint-400 transition-[width] duration-300" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs font-semibold text-leaf-700">
                {saving > 0 ? t("boxes.builder.youSave", { amount: rupees(saving) }) : bundle.pricing === "FIXED_PRICE" ? `${t("boxes.builder.boxPrice")} ${rupees(bundle.value)}` : t("boxes.builder.pctWhenFull", { pct: bundle.value })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              {units > 0 && <button type="button" className="btn-ghost !px-4" onClick={() => setPicks({})}>{t("boxes.builder.startAgain")}</button>}
              <button type="button" className="btn-primary flex-1 py-3 sm:flex-none" disabled={!complete || disabled} onClick={submit}>
                {editing ? t("boxes.builder.update") : t("boxes.builder.add")}
              </button>
            </div>
            {status && <p role="status" className="text-sm font-semibold text-leaf-700 sm:col-span-2">{status}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
