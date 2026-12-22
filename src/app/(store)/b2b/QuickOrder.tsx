"use client";

import { useRouter } from "next/navigation";
import { advanceFor } from "@/lib/b2b/b2bAdvance";
import { useEffect, useMemo, useState } from "react";
import { rupees } from "@/lib/core/money";
import type { B2BQuote } from "@/lib/b2b/b2b";
import { orderLines, readSheetFile } from "@/lib/core/sheetFile";
import { useT } from "@/i18n/client";
import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";
import { rich, apiText, msgText } from "../account/rich";

/** Problems and credit reasons from /api/b2b/quote (English), in the visitor's language. */
function problemText(t: TFn<TKey>, p: string, nameOf: (en: string) => string) {
  let m = /^(.+) is sold in cases of (\d+)$/.exec(p);
  if (m) return t("b2b.quick.problems.soldInCases", { name: nameOf(m[1]), pack: m[2] });
  m = /^(.+): minimum (\d+) cases? \((\d+) units\)$/.exec(p);
  if (m) return t("b2b.quick.problems.minCases", { name: nameOf(m[1]), count: Number(m[2]), units: m[3] });
  m = /^(.+): only (-?\d+) units in stock\. Request a quote for larger quantities\.$/.exec(p);
  if (m) return t("b2b.quick.problems.onlyUnits", { name: nameOf(m[1]), count: m[2] });
  m = /^Minimum order value is (₹[\d,]+)$/.exec(p);
  if (m) return t("b2b.quick.problems.minOrder", { amount: m[1] });
  if (p === "Some items are no longer available") return t("b2b.quick.problems.unavailable");
  if (p === "Your account is set up for prepaid orders") return t("b2b.quick.creditReason.prepaid");
  if (p === "Please clear overdue invoices to order on credit") return t("b2b.quick.creditReason.overdue");
  if (p === "This order is above your available credit") return t("b2b.quick.creditReason.above");
  return msgText(t, p);
}

export type SheetRow = {
  variantId: string; sku: string; category: string; name: string; label: string; casePack: number; minCases: number;
  unitPaise: number; retailPaise: number; mrpPaise: number; stock: number; gstRatePct: number;
  specSheetUrl?: string | null; labReportUrl?: string | null;
};
type Props = {
  /** Prefill from a past order ("Order again"). */
  reorder?: { number: string; cases: Record<string, number>; skipped: number } | null;
  rows: SheetRow[];
  business: { name: string; address: string; gstin: string };
  credit: { limitPaise: number; days: number; outstandingPaise: number; overduePaise: number; availablePaise: number };
  minOrderPaise: number;
  canOrder: boolean;
  /** Bulk discounts by cases of one pack (empty = none). */
  slabs?: { minCases: number; pct: number }[];
  /** Part-advance option: % to pay first (0 = off) and days until the balance is due. */
  advancePct?: number;
  advanceDays?: number;
  /** Saved delivery sites (QA-028). */
  sites?: Site[];
};
type Site = { id: string; label: string; name: string; phone: string; line1: string; line2: string | null; city: string; pincode: string };
const EMPTY_SITE = { label: "", name: "", phone: "", line1: "", line2: "", city: "", pincode: "" };

const KEY = "nfz_b2b_sheet_v1";

export function QuickOrder({ rows, business, credit, minOrderPaise, canOrder, reorder, slabs = [], advancePct = 0, advanceDays = 0, sites: initialSites = [] }: Props) {
  const router = useRouter();
  const t = useT();
  const [cases, setCases] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState("");
  const [paste, setPaste] = useState("");
  const [pasteMsg, setPasteMsg] = useState<string | null>(null);
  const [sites, setSites] = useState<Site[]>(initialSites);
  const [siteId, setSiteId] = useState("");
  const [siteForm, setSiteForm] = useState<typeof EMPTY_SITE | null>(null);
  const [siteMsg, setSiteMsg] = useState<string | null>(null);
  const [quote, setQuote] = useState<B2BQuote | null>(null);
  const [method, setMethod] = useState<"CREDIT" | "BANK_TRANSFER" | "ONLINE" | "ADVANCE">(credit.days > 0 ? "CREDIT" : "BANK_TRANSFER");
  const [po, setPo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // "Order again" replaces the saved sheet with that order's cases; otherwise restore the saved sheet.
    if (reorder) return setCases(reorder.cases);
    try { const raw = localStorage.getItem(KEY); if (raw) setCases(JSON.parse(raw)); } catch {}
  }, [reorder]);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(cases)); } catch {}
  }, [cases]);

  const byId = useMemo(() => new Map(rows.map((r) => [r.variantId, r])), [rows]);
  const lines = useMemo(
    () => Object.entries(cases).filter(([id, c]) => c > 0 && byId.has(id)).map(([id, c]) => ({ variantId: id, qty: c * byId.get(id)!.casePack })),
    [cases, byId],
  );
  const key = JSON.stringify(lines);

  useEffect(() => {
    if (!lines.length) return setQuote(null);
    const t = setTimeout(() => {
      fetch("/api/b2b/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines }) })
        .then((r) => r.json()).then(setQuote).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (quote && method === "CREDIT" && !quote.credit.allowed) setMethod("BANK_TRANSFER");
  }, [quote, method]);

  // Quote lines and problems name products in English; show the translated names from the price sheet.
  const nameOf = (en: string) => {
    const r = quote?.lines.find((l) => l.productName === en);
    return (r && byId.get(r.variantId)?.name) ?? en;
  };
  const shown = rows.filter((r) => !filter || `${r.name} ${r.label} ${r.sku} ${r.category}`.toLowerCase().includes(filter.toLowerCase()));
  const groups = [...new Set(shown.map((r) => r.category))];

  /** An uploaded CSV or Excel file (QA-019): its SKU and cases columns go through the same check as pasted lines. */
  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const lines = orderLines(await readSheetFile(file.name, await file.arrayBuffer()));
      if (!lines.length) { setPasteMsg(t("b2b.quick.fileEmpty")); return; }
      applyPaste(lines.join("\n"));
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setPasteMsg(t(code === "too_big" ? "b2b.quick.fileTooBig" : code === "old_excel" ? "b2b.quick.fileOldExcel" : "b2b.quick.fileBad"));
    }
  }

  async function saveSite() {
    if (!siteForm) return;
    setSiteMsg(null);
    const res = await fetch("/api/b2b/sites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(siteForm) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok || !j.site) { setSiteMsg(j.error ?? t("b2b.quick.siteFailed")); return; }
    setSites((s) => [...s, j.site].sort((a, b) => a.label.localeCompare(b.label)));
    setSiteId(j.site.id);
    setSiteForm(null);
  }

  async function removeSite(id: string) {
    const res = await fetch(`/api/b2b/sites?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) { setSites((s) => s.filter((x) => x.id !== id)); setSiteId(""); }
  }

  function applyPaste(text: string = paste) {
    const next = { ...cases };
    let ok = 0;
    const bad: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      // "SKU, cases", "SKU<tab>cases", "SKU;cases" or just "SKU cases"
      const [sku, n] = line.trim().split(/\s*[,\t;]\s*|\s+/).map((x) => x?.trim());
      if (!sku) continue;
      const row = rows.find((r) => r.sku.toUpperCase() === sku.toUpperCase());
      const c = Number(n);
      if (!row || !Number.isInteger(c) || c < 0) { bad.push(sku); continue; }
      next[row.variantId] = c;
      ok++;
    }
    setCases(next);
    setPasteMsg(`${t("b2b.quick.pasted", { count: ok })}${bad.length ? `. ${t("b2b.quick.notRecognised", { skus: bad.slice(0, 5).join(", ") })}` : ""}`);
    if (!bad.length) setPaste("");
  }

  async function placeOrder() {
    setBusy(true); setError(null);
    const res = await fetch("/api/b2b/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines, paymentMethod: method, poNumber: po || undefined, siteId: siteId || undefined }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : null;
    if (!res) { setBusy(false); return setError(t("common.networkError")); }
    if (!res.ok) { setBusy(false); return setError(apiText(t, j)); }
    setCases({});
    router.push(j.next);
  }

  async function requestQuote() {
    setBusy(true); setError(null);
    const res = await fetch("/api/b2b/quotes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines, note: note || undefined }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : null;
    if (!res) { setBusy(false); return setError(t("common.networkError")); }
    if (!res.ok) { setBusy(false); return setError(apiText(t, j)); }
    setCases({});
    router.push(`/b2b/quotes/${j.number}`);
  }

  const onlyStockOrMin = quote?.problems.every((p) => p.includes("in stock") || p.startsWith("Minimum order")) ?? false;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="grid content-start gap-4">
        {slabs.length > 0 && <p className="rounded-lg bg-grain-50 px-4 py-3 text-sm"><b>{t("b2b.quick.slabTitle")}</b> {slabs.map((s) => t("b2b.quick.slabItem", { cases: s.minCases, pct: s.pct })).join(" · ")}</p>}
        {reorder && <p className="rounded-lg bg-leaf-50 px-4 py-3 text-sm">{t("b2b.quick.reordered", { number: reorder.number })}{reorder.skipped ? ` ${t("b2b.quick.reorderSkipped", { count: reorder.skipped })}` : ""}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="flt" className="sr-only">{t("b2b.quick.filter")}</label>
          <input id="flt" className="input max-w-xs" placeholder={t("b2b.quick.filterPlaceholder")} value={filter} onChange={(e) => setFilter(e.target.value)} />
          <details className="relative">
            <summary className="btn-ghost cursor-pointer list-none">{t("b2b.quick.paste")}</summary>
            <div className="absolute z-10 mt-2 grid w-80 max-w-[calc(100vw-2rem)] gap-2 rounded-xl border border-line bg-white p-4 shadow-lg">
              <label htmlFor="paste" className="text-sm">{rich(t("b2b.quick.pasteLabel"), { fmt: <b>{t("b2b.quick.pasteFmt")}</b> })}</label>
              <textarea id="paste" className="input min-h-28 font-mono text-xs" placeholder={"NFZ-0001, 10\nNFZ-0004, 5"} value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button type="button" className="btn-primary" onClick={() => applyPaste()}>{t("b2b.quick.addToOrder")}</button>
              <label className="grid gap-1 border-t border-line pt-2 text-sm">
                <span>{t("b2b.quick.uploadFile")}</span>
                <input type="file" accept=".csv,.txt,.xlsx,text/csv" className="text-xs" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
                <span className="text-xs text-ink-soft">{t("b2b.quick.uploadHint")}</span>
              </label>
              {pasteMsg && <p className="text-xs text-ink-soft">{pasteMsg}</p>}
            </div>
          </details>
          {lines.length > 0 && <button type="button" className="text-sm text-ink-soft underline" onClick={() => setCases({})}>{t("b2b.quick.clearAll")}</button>}
        </div>

        <div className="card overflow-x-auto">
          <table className="w-full text-sm xl:min-w-[720px]">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-3 py-3 sm:px-4">{t("b2b.quick.product")}</th><th className="hidden xl:table-cell xl:px-2">{t("b2b.quick.sku")}</th><th className="hidden text-right sm:table-cell sm:px-2">{t("b2b.quick.case")}</th><th className="px-2 text-right">{t("b2b.quick.yourPrice")}</th><th className="hidden text-right xl:table-cell xl:px-2">{t("b2b.quick.margin")}</th><th className="hidden text-right sm:table-cell sm:px-2">{t("b2b.quick.stock")}</th><th className="px-2 text-center sm:px-4">{t("b2b.quick.cases")}</th></tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g} className="divide-y divide-line">
                <tr className="bg-leaf-50"><th colSpan={7} className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-leaf-800">{g}</th></tr>
                {shown.filter((r) => r.category === g).map((r) => {
                  const c = cases[r.variantId] ?? 0;
                  const margin = Math.round(((r.mrpPaise - r.unitPaise) / r.mrpPaise) * 100);
                  const out = r.stock < r.casePack;
                  return (
                    <tr key={r.variantId} className={c > 0 ? "bg-grain-50/60" : ""}>
                      <td className="px-3 py-2.5 sm:px-4">{r.name}<span className="block text-xs text-ink-faint">{r.label}</span>
                        {/* Phones: case size, stock and SKU sit under the name instead of in their own columns. */}
                        <span className="block text-xs text-ink-soft sm:hidden">
                          {t("b2b.quick.units", { count: r.casePack })}{r.minCases > 1 && <> · {t("b2b.quick.minCases", { count: r.minCases })}</>}
                          {" · "}<span className={out ? "font-semibold text-red-700" : ""}>{out ? t("b2b.quick.out") : t("b2b.quick.stockCases", { count: Math.floor(r.stock / r.casePack) })}</span>
                        </span>
                        {/* Until there's room for its own column (1280px+), the SKU sits under the name. */}
                        <span className="block font-mono text-[11px] text-ink-faint xl:hidden">{r.sku}</span>
                        {(r.specSheetUrl || r.labReportUrl) && (
                          <span className="mt-0.5 flex gap-2 text-xs">
                            {r.specSheetUrl && <a href={r.specSheetUrl} target="_blank" rel="noopener noreferrer" className="text-leaf-700 underline">{t("b2b.quick.specSheet")}</a>}
                            {r.labReportUrl && <a href={r.labReportUrl} target="_blank" rel="noopener noreferrer" className="text-leaf-700 underline">{t("b2b.quick.labReport")}</a>}
                          </span>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap font-mono text-xs xl:table-cell xl:px-2">{r.sku}</td>
                      <td className="tnum hidden text-right sm:table-cell sm:px-2">{t("b2b.quick.units", { count: r.casePack })}{r.minCases > 1 && <span className="block text-[11px] text-ink-faint">{t("b2b.quick.minCases", { count: r.minCases })}</span>}</td>
                      <td className="tnum px-2 text-right font-semibold">{rupees(r.unitPaise, { decimals: true })}<span className="block text-[11px] font-normal text-ink-faint">{t("b2b.quick.mrp", { price: rupees(r.mrpPaise) })}<span className="block whitespace-nowrap xl:hidden">{t("b2b.quick.marginPct", { pct: margin })}</span></span></td>
                      <td className="tnum hidden text-right xl:table-cell xl:px-2">{margin}%</td>
                      <td className={`tnum hidden text-right sm:table-cell sm:px-2 ${out ? "text-red-700" : ""}`}>{out ? t("b2b.quick.out") : t("b2b.quick.stockCases", { count: Math.floor(r.stock / r.casePack) })}</td>
                      <td className="px-2 sm:px-4">
                        <div className="mx-auto flex w-28 items-center rounded-lg border border-line bg-white">
                          <button type="button" className="h-8 w-8 hover:bg-leaf-50" aria-label={t("b2b.quick.fewer", { name: r.name })} onClick={() => setCases((s) => ({ ...s, [r.variantId]: Math.max(0, c - 1) }))}>−</button>
                          <input aria-label={t("b2b.quick.casesOf", { name: r.name, label: r.label })} inputMode="numeric" className="tnum h-8 w-12 border-x border-line text-center text-sm focus:outline-none" value={c || ""} placeholder="0"
                            onChange={(e) => setCases((s) => ({ ...s, [r.variantId]: Math.min(9999, Number(e.target.value.replace(/\D/g, "")) || 0) }))} />
                          <button type="button" className="h-8 w-8 hover:bg-leaf-50" aria-label={t("b2b.quick.more", { name: r.name })} onClick={() => setCases((s) => ({ ...s, [r.variantId]: c + 1 }))}>+</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
        <p className="text-xs text-ink-faint">{t("b2b.quick.gstNote")}</p>
      </div>

      <aside className="grid h-max gap-4 lg:sticky lg:top-24">
        {credit.days > 0 && (
          <div className="card grid gap-1 p-4 text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("b2b.quick.credit", { count: credit.days })}</span>
            <div className="flex justify-between"><span>{t("b2b.quick.available")}</span><b className="tnum">{rupees(credit.availablePaise)}</b></div>
            <div className="flex justify-between text-ink-soft"><span>{t("b2b.quick.outstanding")}</span><span className="tnum">{t("b2b.quick.outOf", { amount: rupees(credit.outstandingPaise), limit: rupees(credit.limitPaise) })}</span></div>
            {credit.overduePaise > 0 && <div className="flex justify-between font-semibold text-red-700"><span>{t("b2b.quick.overdue")}</span><span className="tnum">{rupees(credit.overduePaise)}</span></div>}
          </div>
        )}
        {!canOrder && (
          <p className="rounded-lg bg-grain-50 px-4 py-3 text-sm text-grain-700">{t("b2b.quick.accountsRole")}</p>
        )}
        {canOrder && <div className="card grid gap-3 p-5">
          <h2 className="text-lg font-bold">{t("b2b.quick.summary")}</h2>
          {!lines.length ? (
            <p className="text-sm text-ink-soft">{t("b2b.quick.enterCases", { amount: rupees(minOrderPaise) })}</p>
          ) : !quote ? (
            <p className="text-sm text-ink-soft">{t("b2b.quick.calculating")}</p>
          ) : (
            <>
              <ul className="grid gap-1.5 text-sm">
                {quote.lines.map((l) => (
                  <li key={l.variantId} className="grid gap-0.5">
                    <span className="flex justify-between gap-2"><span className="min-w-0">{byId.get(l.variantId)?.name ?? l.productName} <span className="text-ink-faint">· {t("b2b.quick.lineCases", { cases: l.cases, pack: l.casePack })}</span></span><span className="tnum shrink-0">{rupees(l.linePaise)}</span></span>
                    {l.slabPct > 0 && <span className="text-xs font-semibold text-leaf-700">{t("b2b.quick.slabApplied", { pct: l.slabPct })}</span>}
                    {l.nextSlab && <span className="text-xs text-ink-soft">{t("b2b.quick.slabNext", { count: l.nextSlab.minCases - Math.floor(l.cases), pct: l.nextSlab.pct })}</span>}
                  </li>
                ))}
              </ul>
              <dl className="grid gap-1 border-t border-line pt-3 text-sm">
                <div className="flex justify-between"><dt>{t("b2b.quick.goods")}</dt><dd className="tnum">{rupees(quote.subtotalPaise)}</dd></div>
                <div className="flex justify-between"><dt>{t("b2b.quick.freight")}</dt><dd className="tnum">{quote.shippingPaise ? rupees(quote.shippingPaise) : t("common.free")}</dd></div>
                <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>{t("common.total")}</dt><dd className="tnum">{rupees(quote.totalPaise)}</dd></div>
                <p className="tnum text-xs text-ink-faint">{t("b2b.quick.inclGstUnits", { tax: rupees(quote.taxPaise, { decimals: true }), units: quote.lines.reduce((s, l) => s + l.qty, 0) })}</p>
                {quote.needsEwayBill && <p className="text-xs text-ink-soft">{t("b2b.quick.eway")}</p>}
              </dl>
              {quote.problems.map((p) => <p key={p} className="rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">{problemText(t, p, nameOf)}</p>)}

              {quote.problems.length === 0 && (
                <>
                  <fieldset className="grid gap-2 border-t border-line pt-3">
                    <legend className="label">{t("b2b.quick.payment")}</legend>
                    {(["CREDIT", "BANK_TRANSFER", "ADVANCE", "ONLINE"] as const).filter((m) => m !== "ADVANCE" || (advancePct > 0 && credit.days > 0)).map((m) => {
                      const disabled = m === "CREDIT" && !quote.credit.allowed;
                      const label = m === "CREDIT" ? t("b2b.payment.creditDays", { count: credit.days }) : t(`b2b.payment.${m}`);
                      const sub = m === "CREDIT" ? (quote.credit.reason ? problemText(t, quote.credit.reason, nameOf) : t("b2b.payment.creditSub")) : m === "BANK_TRANSFER" ? t("b2b.payment.bankSub") : m === "ADVANCE" ? t("b2b.payment.advanceSub", { pct: advancePct, amount: rupees(advanceFor(quote.totalPaise, advancePct)), days: advanceDays }) : t("b2b.payment.onlineSub");
                      return (
                        <label key={m} className={`flex gap-2 rounded-lg border p-2.5 text-sm ${method === m ? "border-leaf-700 bg-leaf-50" : "border-line"} ${disabled ? "opacity-50" : "cursor-pointer"}`}>
                          <input type="radio" name="pm" checked={method === m} disabled={disabled} onChange={() => setMethod(m)} className="mt-0.5 accent-leaf-700" />
                          <span><b className="block">{label}</b><span className="text-xs text-ink-soft">{sub}</span></span>
                        </label>
                      );
                    })}
                  </fieldset>
                  <div><label htmlFor="po" className="label">{t("b2b.quick.po")}</label><input id="po" className="input" value={po} onChange={(e) => setPo(e.target.value)} maxLength={40} /></div>
                  <div className="grid gap-1.5">
                    <label htmlFor="site" className="label">{t("b2b.quick.deliverySite")}</label>
                    <select id="site" className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                      <option value="">{t("b2b.quick.registeredAddress")}</option>
                      {sites.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                    {(() => {
                      const s = sites.find((x) => x.id === siteId);
                      return (
                        <p className="text-xs text-ink-soft">
                          {s ? t("b2b.quick.deliveringTo", { name: `${s.name} (${s.phone})`, address: `${s.line1}${s.line2 ? `, ${s.line2}` : ""}, ${s.city} ${s.pincode}` }) : t("b2b.quick.deliveringTo", { name: business.name, address: business.address })}
                          {s && canOrder && <button type="button" className="ml-2 text-red-700 underline" onClick={() => removeSite(s.id)}>{t("b2b.quick.removeSite")}</button>}
                        </p>
                      );
                    })()}
                    {canOrder && !siteForm && <button type="button" className="justify-self-start text-xs font-semibold text-leaf-700 underline" onClick={() => setSiteForm({ ...EMPTY_SITE })}>{t("b2b.quick.addSite")}</button>}
                    {siteForm && (
                      <div className="grid gap-1.5 rounded-lg border border-line p-2.5">
                        {(["label", "name", "phone", "line1", "line2", "city", "pincode"] as const).map((k) => (
                          <input key={k} aria-label={t(`b2b.quick.site.${k}`)} placeholder={t(`b2b.quick.site.${k}`)} className="input py-1.5 text-sm" value={siteForm[k]} inputMode={k === "phone" || k === "pincode" ? "numeric" : undefined} onChange={(e) => setSiteForm({ ...siteForm, [k]: e.target.value })} />
                        ))}
                        <p className="text-xs text-ink-soft">{t("b2b.quick.siteSameState")}</p>
                        {siteMsg && <p role="alert" className="text-xs text-red-700">{siteMsg}</p>}
                        <div className="flex gap-2"><button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={saveSite}>{t("b2b.quick.saveSite")}</button><button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => { setSiteForm(null); setSiteMsg(null); }}>{t("common.cancel")}</button></div>
                      </div>
                    )}
                  </div>
                </>
              )}
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
              <button className="btn-primary w-full py-3" disabled={busy || quote.problems.length > 0} onClick={placeOrder}>{busy ? t("b2b.quick.placing") : t("b2b.quick.place", { amount: rupees(quote.totalPaise) })}</button>
              <div className="grid gap-2 border-t border-line pt-3">
                <p className="text-xs text-ink-soft">{onlyStockOrMin && quote.problems.length ? `${t("b2b.quick.cantPlace")} ` : ""}{t("b2b.quick.largeQty")}</p>
                <label htmlFor="qn" className="sr-only">{t("b2b.quick.noteLabel")}</label>
                <textarea id="qn" className="input min-h-16 text-sm" placeholder={t("b2b.quick.notePlaceholder")} value={note} onChange={(e) => setNote(e.target.value)} />
                <button className="btn-ghost w-full" disabled={busy} onClick={requestQuote}>{t("b2b.quick.requestQuote")}</button>
              </div>
            </>
          )}
        </div>}
      </aside>
    </div>
  );
}
