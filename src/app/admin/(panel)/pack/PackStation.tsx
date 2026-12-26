"use client";

import { ItemPhoto } from "../orders/ItemPhoto";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { lookupOrderForPacking, packScannedOrder, type PackOrder } from "../../packActions";
import { TagPills, PriorityMark } from "../orders/TagPills";

type Flash = { tone: "ok" | "warn" | "error"; text: string } | null;

function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 880 : 220;
    osc.type = ok ? "sine" : "square";
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.35));
    osc.onended = () => ctx.close();
  } catch {
    /* sound is a nice-to-have */
  }
}

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

export function PackStation() {
  const [order, setOrder] = useState<PackOrder | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<string[]>([]);
  const [flash, setFlash] = useState<Flash>(null);
  const [override, setOverride] = useState("");
  const [packed, setPacked] = useState<{ id: string; number: string } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const focus = () => setTimeout(() => input.current?.focus(), 0);
  useEffect(() => {
    focus();
    setCameraSupported("BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia);
  }, []);
  // The scan box is disabled while a lookup or save runs, which drops the cursor; put it back once it's done,
  // so a barcode scanner's next scan lands in the box.
  useEffect(() => {
    if (!pending) focus();
  }, [pending]);

  const total = order?.lines.reduce((s, l) => s + l.qty, 0) ?? 0;
  const done = order ? order.lines.reduce((s, l) => s + Math.min(counts[l.sku] ?? 0, l.qty), 0) : 0;
  const extras = Object.entries(counts).filter(([sku, n]) => n > 0 && !order?.lines.some((l) => l.sku === sku));
  const complete = !!order && order.lines.every((l) => (counts[l.sku] ?? 0) === l.qty) && extras.length === 0;

  const loadOrder = useCallback((code: string) => {
    start(async () => {
      const r = await lookupOrderForPacking(code);
      if (r.error || !r.order) {
        beep(false);
        setFlash({ tone: "error", text: r.error ?? "Order not found" });
      } else {
        beep(true);
        setOrder(r.order);
        setCounts({});
        setHistory([]);
        setOverride("");
        setPacked(null);
        setFlash({ tone: "ok", text: `${r.order.number} loaded. Scan each item.` });
      }
      focus();
    });
  }, []);

  const scan = useCallback((raw: string) => {
    const code = raw.trim();
    if (!code) return;
    if (!order) return loadOrder(code);
    const upper = code.toUpperCase();
    if (upper === order.number) {
      setFlash({ tone: "warn", text: "That's this order's own barcode. Scan the products." });
      return;
    }
    const line = order.lines.find((l) => l.sku.toUpperCase() === upper);
    if (!line) {
      beep(false);
      // Probably the next order's slip: offer to switch only if nothing has been scanned yet.
      if (/^NFZ-\d{6}$/.test(upper) && done === 0) return loadOrder(code);
      setFlash({ tone: "error", text: `${code} is not in this order. Put it back.` });
      return;
    }
    const n = counts[line.sku] ?? 0;
    if (n >= line.qty) {
      beep(false);
      setFlash({ tone: "error", text: `Too many: ${line.productName} (${line.variantLabel}) needs only ${line.qty}.` });
      return;
    }
    beep(true);
    setCounts((c) => ({ ...c, [line.sku]: n + 1 }));
    setHistory((h) => [...h, line.sku]);
    setFlash({ tone: "ok", text: `✓ ${line.productName} · ${line.variantLabel} (${n + 1} of ${line.qty})` });
  }, [order, counts, done, loadOrder]);

  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setCounts((c) => ({ ...c, [last]: Math.max(0, (c[last] ?? 0) - 1) }));
    setFlash({ tone: "warn", text: `Removed one ${last}` });
    focus();
  };

  const pack = () => {
    if (!order) return;
    start(async () => {
      const r = await packScannedOrder(order.id, counts, complete ? null : override);
      if (r.error) {
        beep(false);
        setFlash({ tone: "error", text: r.error });
      } else {
        beep(true);
        setPacked({ id: order.id, number: order.number });
        setOrder(null);
        setFlash({ tone: "ok", text: `${r.ok}. Scan the next order's packing slip.` });
      }
      focus();
    });
  };

  // Camera scanning (Chrome on Android and some desktops support BarcodeDetector).
  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let stop = false;
    let last = "";
    let lastAt = 0;
    (async () => {
      try {
        const D = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        const detector = new D({ formats: ["code_128", "qr_code", "ean_13"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        while (!stop) {
          const found = await detector.detect(video.current).catch(() => []);
          const v = found[0]?.rawValue;
          // Ignore the same code held in front of the camera for a moment.
          if (v && (v !== last || Date.now() - lastAt > 1500)) {
            last = v;
            lastAt = Date.now();
            document.dispatchEvent(new CustomEvent("pack-scan", { detail: v }));
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setFlash({ tone: "error", text: "Couldn't open the camera. Use a barcode scanner or type the code." });
        setCamera(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [camera]);

  useEffect(() => {
    const onScan = (e: Event) => scan((e as CustomEvent<string>).detail);
    document.addEventListener("pack-scan", onScan);
    return () => document.removeEventListener("pack-scan", onScan);
  }, [scan]);

  const tone = flash?.tone === "ok" ? "bg-leaf-100 text-leaf-800" : flash?.tone === "warn" ? "bg-grain-100 text-grain-700" : "bg-red-50 text-red-700";

  return (
    <div className="grid gap-5">
      <form
        className="card grid gap-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const v = input.current?.value ?? "";
          if (input.current) input.current.value = "";
          scan(v);
        }}
      >
        <label htmlFor="scan" className="label">{order ? "Scan a product barcode (SKU)" : "Scan the packing slip, or type the order number or AWB"}</label>
        <div className="flex gap-2">
          <input id="scan" ref={input} className="input font-mono text-lg" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={order ? "e.g. NFZ-0003" : "e.g. NFZ-100010"} disabled={pending} />
          <button className="btn-primary" disabled={pending}>Enter</button>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {cameraSupported && <button type="button" className="btn-ghost" onClick={() => setCamera((c) => !c)}>{camera ? "Stop camera" : "Use camera"}</button>}
          {order && <button type="button" className="btn-ghost" onClick={undo} disabled={!history.length}>Undo last scan</button>}
          {order && <button type="button" className="btn-ghost" onClick={() => { setOrder(null); setFlash(null); focus(); }}>Change order</button>}
        </div>
        {camera && <video ref={video} className="aspect-video w-full max-w-md rounded-lg bg-ink object-cover" muted playsInline />}
        {flash && <p role="status" aria-live="assertive" className={`rounded-lg px-3 py-2 text-sm font-semibold ${tone}`}>{flash.text}</p>}
      </form>

      {packed && !order && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="font-semibold">{packed.number} is packed.</p>
          <div className="flex gap-2">
            <Link href={`/admin/print/label?ids=${packed.id}`} target="_blank" className="btn-primary">Print shipping label</Link>
            <Link href={`/admin/orders/${packed.id}`} className="btn-ghost">Open order</Link>
          </div>
        </div>
      )}

      {order && (
        <section className="card grid gap-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-xl font-bold">{order.number} <PriorityMark priority={order.priority} /></h2>
              <p className="text-sm text-ink-soft">{order.shipName} · {order.city} {order.pincode}</p>
              <TagPills tags={order.tags} className="mt-1" />
            </div>
            <span className={`pill px-3 py-1 ${order.cod ? "bg-grain-100 text-grain-700" : "bg-leaf-100 text-leaf-800"}`}>{order.cod ? "COD" : "Prepaid"}</span>
          </div>
          {order.localSlot && (
            <p className="rounded-lg border-2 border-sky-400 bg-sky-100 px-3 py-2 text-sm" role="status">
              <b>Own delivery · {order.localSlot}</b>. Our rider takes this one: don’t book a courier. After packing, send it out from <Link href="/admin/local-deliveries" className="font-semibold text-leaf-700 underline">Local deliveries</Link>.
            </p>
          )}
          {order.addressChangedAt && (
            <p className="rounded-lg border-2 border-grain-300 bg-grain-50 px-3 py-2 text-sm">
              <b>Address changed by customer</b> ({order.addressChangedAt}). If the packing slip was printed before that, <Link href={`/admin/print/packing-slip?ids=${order.id}`} target="_blank" className="font-semibold text-leaf-700 underline">print it again</Link>.
            </p>
          )}
          {order.gift && (
            <div className="grid gap-1 rounded-lg border-2 border-grain-500 bg-grain-50 px-4 py-3" role="status">
              <p className="text-lg font-bold text-grain-700"><span aria-hidden>🎁 </span>GIFT{order.gift.wrap ? " · gift wrap this parcel" : ""}</p>
              <p className="text-sm">Put the printed message card in the box. No invoice or prices inside.</p>
              {order.gift.message && <p className="whitespace-pre-line text-sm italic">“{order.gift.message}”{order.gift.from ? ` · from ${order.gift.from}` : ""}</p>}
              <Link href={`/admin/print/gift-card?ids=${order.id}`} target="_blank" className="justify-self-start text-sm font-semibold text-leaf-700 underline">Print message card</Link>
            </div>
          )}
          {order.notes && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm"><b>Note:</b> {order.notes}</p>}
          <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Items scanned">
            <div className="h-full bg-leaf-600 transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          <ul className="divide-y divide-line">
            {order.lines.map((l) => {
              const n = counts[l.sku] ?? 0;
              const ok = n === l.qty;
              return (
                <li key={l.sku} className={`flex items-center justify-between gap-3 py-3 ${ok ? "text-leaf-800" : ""}`}>
                  <ItemPhoto photo={{ name: l.productName, imageUrl: l.imageUrl, imageColor: l.imageColor }} className="h-14 w-14" />
                  <span className="mr-auto">
                    <span className="font-semibold">{ok ? "✓ " : ""}{l.productName}</span> <span className="text-sm text-ink-soft">{l.variantLabel}</span>
                    <span className="block font-mono text-xs text-ink-faint">{l.sku}{l.batches.length ? ` · batch ${l.batches.join(", ")}` : ""}</span>
                  </span>
                  <span className="tnum text-2xl font-bold">{n}<span className="text-base text-ink-faint">/{l.qty}</span></span>
                </li>
              );
            })}
            {extras.map(([sku, n]) => <li key={sku} className="py-3 text-red-700">{sku} × {n} is not in this order</li>)}
          </ul>
          {complete ? (
            <button type="button" className="btn-primary text-base" onClick={pack} disabled={pending}>{total === 1 ? "Item checked" : `All ${total} items checked`} · Mark packed</button>
          ) : (
            <details className="text-sm">
              <summary className="cursor-pointer text-ink-soft">Can&apos;t scan an item? Pack anyway with a reason</summary>
              <div className="mt-2 flex gap-2">
                <label htmlFor="override" className="sr-only">Reason</label>
                <input id="override" value={override} onChange={(e) => setOverride(e.target.value)} className="input" placeholder="e.g. barcode label torn, checked by eye" />
                <button type="button" className="btn-ghost text-red-700" onClick={pack} disabled={pending || !override.trim()}>Pack anyway</button>
              </div>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
