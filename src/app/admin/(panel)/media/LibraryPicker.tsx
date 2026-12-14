"use client";

import { useId, useState } from "react";

export type PickerItem = { fileName: string; title: string; alt: string; width: number | null; height: number | null };
const url = (f: string) => `/api/media/library/${f}`;

/**
 * "Choose from library": a button that opens a searchable grid of Media library pictures.
 * With `name`, the chosen picture's address is also submitted as a hidden form field.
 */
export function LibraryPicker({ items, onPick, name, label = "Choose from library" }: {
  items: PickerItem[];
  onPick?: (item: PickerItem, address: string) => void;
  name?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState<PickerItem | null>(null);
  const id = useId();
  const shown = q ? items.filter((i) => `${i.title} ${i.alt}`.toLowerCase().includes(q.toLowerCase())) : items;
  return (
    <div className="grid gap-2">
      {name && <input type="hidden" name={name} value={chosen ? url(chosen.fileName) : ""} />}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost px-4 py-2" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>{open ? "Close library" : label}</button>
        {chosen && <span className="text-sm">Chosen: <b>{chosen.title}</b></span>}
      </div>
      {open && (
        <div id={id} className="grid gap-2 rounded-md border border-line bg-white p-3">
          {items.length === 0 ? (
            <p className="text-sm text-ink-soft">The library is empty. Upload pictures on <a href="/admin/media" target="_blank" rel="noopener" className="text-leaf-700 underline">Media library</a>.</p>
          ) : (
            <>
              <label className="sr-only" htmlFor={`${id}-q`}>Search the library</label>
              <input id={`${id}-q`} value={q} onChange={(e) => setQ(e.target.value)} className="input" placeholder="Search by name or description" />
              <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {shown.map((i) => (
                  <li key={i.fileName}>
                    <button
                      type="button"
                      onClick={() => { setChosen(i); setOpen(false); onPick?.(i, url(i.fileName)); }}
                      className={`grid w-full gap-1 rounded-md border p-1 text-left text-xs hover:border-leaf-600 ${chosen?.fileName === i.fileName ? "border-leaf-700 ring-2 ring-leaf-100" : "border-line"}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own media route */}
                      <img src={url(i.fileName)} alt="" loading="lazy" className="aspect-square w-full bg-leaf-50 object-contain" />
                      <span className="truncate">{i.title}</span>
                    </button>
                  </li>
                ))}
                {shown.length === 0 && <li className="col-span-full text-sm text-ink-soft">No pictures match.</li>}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
