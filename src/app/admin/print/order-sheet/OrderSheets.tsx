"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Barcode } from "@/components/Barcode";
import { rupees } from "@/lib/core/money";
import {
  BLOCKS, DEFAULT_OPTIONS, FIELDS, FIELD_GROUPS, FIELD_KEYS, ITEM_COLUMNS, LIST_PRESETS, PAPERS, SHEET_PRESETS, TEXT_SIZES,
  cleanOptions, columnTotals, fieldGroups, isSum, pageSize, presetOf, type Block, type FieldKey, type ItemColumn, type Paper, type PrintOptions, type PrintOrder,
} from "@/lib/orders/orderPrint";
import { ItemPhoto } from "../../(panel)/orders/ItemPhoto";

const SAVED = "nfz-order-print-v1";
const RIGHT: ItemColumn[] = ["mrp", "price", "gst", "qty", "weight", "amount"];
const BASE_PX = { small: 10, normal: 12, large: 14 };
type Store = { name: string; address: string; gstin: string; fssai: string };

export function OrderSheets({ orders, back, limit, store, printedAt }: { orders: PrintOrder[]; back: string; limit: { found: number; shown: number } | null; store: Store; printedAt: string }) {
  const [opts, setOpts] = useState<PrintOptions>(DEFAULT_OPTIONS);
  // Last choices on this browser. Read after the first paint, so the server and browser draw the same page.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SAVED);
      if (saved) setOpts(cleanOptions(JSON.parse(saved)));
    } catch { /* private window or damaged value: keep the defaults */ }
  }, []);
  const set = (change: Partial<PrintOptions>) => {
    const next = { ...opts, ...change };
    setOpts(next);
    try { localStorage.setItem(SAVED, JSON.stringify(next)); } catch { /* not saved: the choice still applies now */ }
  };
  const page = pageSize(opts);
  const list = opts.mode === "list";
  const preset = presetOf(opts);
  const ids = orders.slice(0, 100).map((o) => o.id).join(",");
  const others = [["packing-slip", "Packing slips"], ["invoices", "Invoices (PDF)"], ["label", "Shipping labels"], ["pick-list", "Pick list"]];

  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[320px_1fr] print:block">
      <style>{`@page { size: ${page.width}mm ${page.height}mm; margin: ${page.margin}mm; }`}</style>

      <aside aria-label="Print options" className="border-b border-line bg-white p-4 text-sm lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-r print:hidden">
        <Link href={back} className="text-ink-soft hover:underline">← Back</Link>
        <h1 className="mt-1 text-xl font-bold">Print {orders.length} order{orders.length === 1 ? "" : "s"}</h1>
        {limit && <p className="mt-1 rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">The list has {limit.found} orders. Only the first {limit.shown} are here: filter the list by date to print the rest.</p>}
        <button type="button" className="btn-primary mt-3 w-full" onClick={() => window.print()}>Print or save as PDF</button>

        <Group title="Layout">
          <Segments value={opts.mode} onChange={(mode) => set({ mode })} options={{ sheet: "Full page per order", list: "Table of orders" }} />
        </Group>
        <Group title="Ready-made choices">
          <div className="grid grid-cols-2 gap-1.5">
            {Object.entries(list ? LIST_PRESETS : SHEET_PRESETS).map(([k, p]) => {
              const { label, ...choice } = p;
              return <button key={k} type="button" aria-pressed={preset === k} onClick={() => set(choice)} className={`rounded-lg border px-3 py-2 font-semibold ${preset === k ? "border-leaf-700 bg-leaf-700 text-white" : "border-line hover:bg-leaf-50"}`}>{label}</button>;
            })}
          </div>
        </Group>
        <Group title="Paper">
          <div className="grid gap-2">
            <label className="grid gap-1"><span className="sr-only">Paper size</span>
              <select className="input" value={opts.paper} onChange={(e) => set({ paper: e.target.value as Paper })}>
                {Object.entries(PAPERS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </select>
            </label>
            {opts.paper !== "roll" && <Segments value={opts.landscape ? "wide" : "tall"} onChange={(v) => set({ landscape: v === "wide" })} options={{ tall: "Upright", wide: "Sideways" }} />}
            <Segments value={opts.text} onChange={(text) => set({ text })} options={TEXT_SIZES} />
          </div>
        </Group>
        {!list && (
          <Group title="Page">
            <Checks names={BLOCKS} on={opts.blocks} onChange={(blocks) => set({ blocks: blocks as Block[] })} />
            <Check label="Each order on a new page" on={opts.newPage} onChange={(newPage) => set({ newPage })} />
            <Check label="Show empty fields too" on={opts.showEmpty} onChange={(showEmpty) => set({ showEmpty })} />
          </Group>
        )}
        {!list && opts.blocks.includes("items") && (
          <Group title="Products table"><Checks names={ITEM_COLUMNS} on={opts.items} onChange={(items) => set({ items: items as ItemColumn[] })} columns /></Group>
        )}
        {FIELD_GROUPS.map((g) => {
          const names = Object.fromEntries(FIELD_KEYS.filter((k) => FIELDS[k].group === g).map((k) => [k, FIELDS[k].label]));
          const chosen = list ? opts.columns : opts.fields;
          const change = (inGroup: string[]) => {
            const next = FIELD_KEYS.filter((k) => (k in names ? inGroup.includes(k) : chosen.includes(k)));
            set(list ? { columns: next } : { fields: next });
          };
          return <Group key={g} title={g}><Checks names={names} on={chosen} onChange={change} /></Group>;
        })}
        <Group title="Other papers for these orders">
          <div className="grid gap-1">
            {others.map(([path, label]) => <a key={path} href={`/admin/print/${path}?ids=${ids}`} target="_blank" rel="noopener" className="rounded-lg px-3 py-2 font-semibold text-leaf-700 hover:bg-leaf-50">{label}</a>)}
            {orders.length > 100 && <p className="px-3 text-xs text-ink-soft">These open the first 100 orders.</p>}
          </div>
        </Group>
      </aside>

      <main className="overflow-x-auto bg-[#eef0ea] p-4 sm:p-8 print:overflow-visible print:bg-white print:p-0">
        {list && opts.columns.length > (opts.landscape ? 14 : 10) && <p className="mx-auto mb-4 max-w-xl rounded-lg bg-white px-4 py-2 text-center text-sm text-grain-700 print:hidden">{opts.columns.length} columns may be too tight on this paper. {opts.landscape ? "Untick a few." : "Choose Sideways or untick a few."}</p>}
        <div style={{ "--w": `${page.width}mm`, "--m": `${page.margin}mm`, fontSize: BASE_PX[opts.text] } as React.CSSProperties} className="mx-auto grid w-[var(--w)] gap-6 leading-snug text-black print:block print:w-auto">
          {list ? <OrderTable orders={orders} columns={opts.columns} printedAt={printedAt} store={store} /> : orders.map((o, i) => (
            <Sheet key={o.id} o={o} opts={opts} store={store} printedAt={printedAt} breakAfter={opts.newPage && i < orders.length - 1} />
          ))}
        </div>
      </main>
    </div>
  );
}

const PAPER = "bg-white p-[var(--m)] shadow-md print:p-0 print:shadow-none";

function Sheet({ o, opts, store, printedAt, breakAfter }: { o: PrintOrder; opts: PrintOptions; store: Store; printedAt: string; breakAfter: boolean }) {
  const has = (b: Block) => opts.blocks.includes(b);
  const roll = opts.paper === "roll";
  const cols = (Object.keys(ITEM_COLUMNS) as ItemColumn[]).filter((c) => opts.items.includes(c));
  // Narrow paper has no room for every column: the other details go under the product's name instead.
  const narrow: ItemColumn[] | null = roll ? ["photo", "qty", "amount"] : opts.paper === "A5" && !opts.landscape ? ["photo", "sku", "price", "gst", "qty", "amount"] : null;
  const beside = narrow ? cols.filter((c) => narrow.includes(c)) : cols;
  const under = cols.filter((c) => !beside.includes(c));
  const photo = beside.includes("photo");
  const rest = beside.filter((c) => c !== "photo");
  return (
    <article className={`${PAPER} grid content-start gap-[1em] ${breakAfter ? "print:break-after-page" : "print:mb-[2em]"}`}>
      <header className={`flex flex-wrap items-start justify-between gap-3 border-b-2 border-black pb-2 ${roll ? "justify-center text-center" : ""}`}>
        <div>
          {has("header") && (
            <div className="mb-1">
              <p className="text-[1.15em] font-bold">{store.name}</p>
              <p className="max-w-[26em]">{store.address}</p>
              <p>{[store.gstin && `GSTIN ${store.gstin}`, store.fssai && `FSSAI ${store.fssai}`].filter(Boolean).join(" · ")}</p>
            </div>
          )}
          <h2 className="text-[1.7em] font-bold leading-tight">Order {o.number}</h2>
          <p className="font-bold uppercase">{[o.express && "Express", o.priority > 0 && (o.priority > 1 ? "Urgent" : "High priority"), o.gift && "Gift order"].filter(Boolean).join(" · ")}</p>
        </div>
        {has("barcode") && <Barcode value={o.number} height={40} module={opts.paper === "A4" ? 2 : 1} showText={false} className="max-w-full" />}
      </header>
      {o.gift && <p className="border-2 border-black px-2 py-1 font-bold">Office copy: do not put this page in the gift parcel.</p>}

      <div className={roll ? "grid gap-[1em]" : "columns-2 gap-[2em]"}>
        {fieldGroups(o, { ...opts, fields: has("items") ? opts.fields.filter((k) => k !== "products") : opts.fields }).map((g) => (
          <section key={g.group} className="mb-[1em] break-inside-avoid">
            <h3 className="mb-1 border-b border-black/40 text-[.9em] font-bold uppercase tracking-wide">{g.group}</h3>
            <dl>
              {g.rows.map((r) => (
                <div key={r.key} className="flex gap-2 py-px">
                  <dt className="w-[42%] shrink-0 text-black/65">{r.label}</dt>
                  <dd className="min-w-0 flex-1 whitespace-pre-line break-words font-semibold">{r.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>

      {has("items") && (
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-black text-left text-[.88em]">
              {photo && <th className="py-1 pr-2"><span className="sr-only">Photo</span></th>}
              <th className="py-1 pr-2">Product</th>
              {rest.map((c) => <th key={c} className={`py-1 pl-2 ${RIGHT.includes(c) ? "text-right" : ""}`}>{ITEM_COLUMNS[c]}</th>)}
            </tr>
          </thead>
          <tbody>
            {o.items.map((i, n) => (
              <tr key={n} className="break-inside-avoid border-b border-black/25 align-top">
                {photo && <td className="w-px py-1 pr-2"><ItemPhoto photo={i} className="h-[3.4em] w-[3.4em]" /></td>}
                <td className="py-1 pr-2">
                  <b>{i.name}</b>{i.free && <b className="ml-1 border border-black px-1 text-[.8em]">FREE GIFT</b>}
                  <span className="block">{i.pack}{i.box && ` · Box: ${i.box}`}</span>
                  {under.length > 0 && <span className="block text-[.9em]">{under.filter((c) => c !== "photo" && i[c]).map((c) => `${ITEM_COLUMNS[c]} ${String(i[c as Exclude<ItemColumn, "photo">]).replace(/\n/g, ", ")}`).join(" · ")}</span>}
                </td>
                {rest.map((c) => <td key={c} className={`whitespace-pre-line py-1 pl-2 ${RIGHT.includes(c) ? "tnum text-right" : ""} ${c === "qty" ? "text-[1.15em] font-bold" : c === "sku" ? "!whitespace-nowrap" : ""}`}>{i[c as Exclude<ItemColumn, "photo">] || "–"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {has("amounts") && (
        <dl className={`tnum break-inside-avoid ${roll ? "" : "ml-auto w-[24em] max-w-full"}`}>
          {o.amounts.map((a, n) => <div key={n} className={`flex justify-between gap-4 py-px ${a.strong ? "border-t border-black text-[1.1em] font-bold" : ""}`}><dt>{a.label}</dt><dd>{a.value}</dd></div>)}
        </dl>
      )}

      {has("history") && o.history.length > 0 && (
        <section>
          <h3 className="mb-1 border-b border-black/40 text-[.9em] font-bold uppercase tracking-wide">Order history</h3>
          <ul>
            {o.history.map((h, n) => <li key={n} className="break-inside-avoid py-px"><span className="tnum">{h.at}</span> · <b>{h.status}</b>{h.note && ` · ${h.note}`} <span className="text-black/65">({h.by})</span></li>)}
          </ul>
        </section>
      )}

      {has("signature") && (
        <div className={`mt-[2em] grid break-inside-avoid gap-[1.5em] ${roll ? "" : "grid-cols-3"}`}>
          {["Packed by", "Checked by", "Received by (signature, date)"].map((l) => <p key={l} className="border-t border-black pt-1">{l}</p>)}
        </div>
      )}
      <p className="text-[.85em] text-black/65">Printed {printedAt}</p>
    </article>
  );
}

function OrderTable({ orders, columns, printedAt, store }: { orders: PrintOrder[]; columns: FieldKey[]; printedAt: string; store: Store }) {
  const totals = columnTotals(orders, columns);
  const units = orders.reduce((s, o) => s + Number(o.values.units), 0);
  const right = (k: FieldKey) => (isSum(k) || k === "units" ? "tnum whitespace-nowrap text-right" : "");
  return (
    <section className={PAPER}>
      <header className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div><p>{store.name}</p><h2 className="text-[1.7em] font-bold leading-tight">Orders</h2></div>
        <p>{orders.length} order{orders.length === 1 ? "" : "s"} · printed {printedAt}</p>
      </header>
      {columns.length === 0 ? <p>Tick at least one column.</p> : (
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y-2 border-black text-left align-bottom text-[.88em]"><th className="py-1 pr-2">#</th>{columns.map((k) => <th key={k} className={`px-1.5 py-1 ${right(k)} !whitespace-normal`}>{FIELDS[k].label}</th>)}</tr>
          </thead>
          <tbody>
            {orders.map((o, n) => (
              <tr key={o.id} className="break-inside-avoid border-b border-black/25 align-top">
                <td className="tnum py-1 pr-2">{n + 1}</td>
                {columns.map((k) => <td key={k} className={`whitespace-pre-line px-1.5 py-1 ${right(k)} ${k === "number" ? "!whitespace-nowrap font-bold" : k === "date" ? "min-w-[7.5em]" : ""}`}>{o.values[k] || "–"}</td>)}
              </tr>
            ))}
            {/* In the body, not a <tfoot>: browsers repeat a footer on every printed page. */}
            {(Object.keys(totals).length > 0 || columns.includes("units")) && (
              <tr className="border-t-2 border-black font-bold">
                <td className="py-1 pr-2">Total</td>
                {columns.map((k) => <td key={k} className={`px-1.5 py-1 ${right(k)}`}>{k === "units" ? units : totals[k] !== undefined ? rupees(totals[k]!, { decimals: true }) : ""}</td>)}
              </tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset className="mt-5"><legend className="mb-2 font-bold">{title}</legend>{children}</fieldset>;
}

function Segments<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Record<T, string> }) {
  return (
    <div className="flex rounded-lg border border-line p-0.5">
      {(Object.entries(options) as [T, string][]).map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`flex-1 rounded-md px-2 py-1.5 font-semibold ${value === k ? "bg-leaf-700 text-white" : "hover:bg-leaf-50"}`}>{label}</button>
      ))}
    </div>
  );
}

function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return <label className="flex cursor-pointer items-center gap-2 py-1"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

function Checks({ names, on, onChange, columns = false }: { names: Record<string, string>; on: readonly string[]; onChange: (on: string[]) => void; columns?: boolean }) {
  const keys = Object.keys(names);
  const chosen = keys.filter((k) => on.includes(k));
  const all = chosen.length === keys.length;
  return (
    <div className="relative">
      <button type="button" onClick={() => onChange(all ? [] : keys)} className="absolute -top-7 right-0 text-xs font-semibold text-leaf-700 underline">{all ? "None" : "All"}</button>
      <div className={columns ? "grid grid-cols-2" : ""}>
        {keys.map((k) => <Check key={k} label={names[k]} on={on.includes(k)} onChange={(v) => onChange(keys.filter((x) => (x === k ? v : on.includes(x))))} />)}
      </div>
    </div>
  );
}
