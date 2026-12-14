"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/i18n/client";
import { rich, apiText } from "../../../account/rich";

type Item = {
  id: string;
  name: string;
  label: string;
  max: number;
  unitPaise: number;
  netUnitPaise: number;
  exchange: { variantId: string; productId: string; name: string; pricePaise: number }[];
};
type Reason = { key: string; label: string; types: string[]; photo: boolean; days: number };

const inr = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const UPI_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export function ReturnForm({
  orderNumber, cod, items, reasons, pointsBonusPct, pickupFeePaise, maxPhotos,
}: {
  orderNumber: string; cod: boolean; items: Item[]; reasons: Reason[]; pointsBonusPct: number; pickupFeePaise: number; maxPhotos: number;
}) {
  const router = useRouter();
  const t = useT();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [swap, setSwap] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [type, setType] = useState("RETURN");
  const [resolution, setResolution] = useState(cod ? "REFUND_BANK" : "REFUND_SOURCE");
  const [upi, setUpi] = useState("");
  const [note, setNote] = useState("");
  const [unopened, setUnopened] = useState(false);
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [state, setState] = useState<"idle" | "sending" | { error: string } | { done: string }>("idle");

  const r = reasons.find((x) => x.key === reason);
  const allowedTypes = r?.types ?? ["RETURN", "REPLACEMENT", "EXCHANGE"];

  const chosen = items.filter((i) => (qty[i.id] ?? 0) > 0);
  const goods = chosen.reduce((s, i) => s + i.netUnitPaise * qty[i.id], 0);
  const estimate = Math.max(0, goods - (reason === "CHANGED_MIND" ? Math.min(pickupFeePaise, goods) : 0));
  const sending = state === "sending";

  if (typeof state === "object" && "done" in state) {
    return (
      <div className="card grid gap-3 p-6" role="status">
        <h2 className="text-xl font-bold">{t("order.returnForm.received", { number: state.done })}</h2>
        <p>{t("order.returnForm.receivedText")}</p>
        <Link href={`/order/${orderNumber}#returns`} className="btn-primary justify-self-start">{t("order.returnForm.seeStatus")}</Link>
      </div>
    );
  }

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    const next = [...photos];
    for (const f of files) {
      if (next.length >= maxPhotos) { setState({ error: t("order.returnForm.maxPhotos", { count: maxPhotos }) }); break; }
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setState({ error: t("order.returnForm.photoType") }); continue; }
      if (f.size > 5 * 1024 * 1024) { setState({ error: t("order.returnForm.photoSize") }); continue; }
      next.push({ file: f, url: URL.createObjectURL(f) });
    }
    setPhotos(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const err =
      chosen.length === 0 ? t("order.returnForm.errItems") :
      !reason ? t("order.returnForm.errReason") :
      r?.photo && photos.length === 0 ? t("order.returnForm.errPhoto") :
      reason === "CHANGED_MIND" && !unopened ? t("order.returnForm.errUnopened") :
      type === "EXCHANGE" && chosen.some((i) => !swap[i.id]) ? t("order.returnForm.errSwap") :
      type === "RETURN" && resolution === "REFUND_BANK" && !UPI_RE.test(upi.trim()) ? t("order.returnForm.errUpi") :
      null;
    if (err) { setState({ error: err }); return; }
    const fd = new FormData();
    fd.set("orderNumber", orderNumber);
    fd.set("reason", reason);
    fd.set("type", type);
    fd.set("note", note);
    if (type === "RETURN") fd.set("resolution", resolution);
    if (type === "RETURN" && resolution === "REFUND_BANK") fd.set("upi", upi.trim());
    if (unopened) fd.set("unopened", "yes");
    fd.set("items", JSON.stringify(chosen.map((i) => ({ orderItemId: i.id, qty: qty[i.id], exchangeVariantId: type === "EXCHANGE" ? swap[i.id] ?? null : null }))));
    photos.forEach((p) => fd.append("photos", p.file));
    setState("sending");
    try {
      const res = await fetch("/api/returns", { method: "POST", body: fd });
      const j = await res.json().catch(() => ({}));
      if (res.ok) { setState({ done: j.number }); router.refresh(); }
      else setState({ error: apiText(t, j, t("order.returnForm.errSend")) });
    } catch {
      setState({ error: t("order.returnForm.errOffline") });
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6" noValidate>
      <fieldset className="card grid gap-3 p-5">
        <legend className="sr-only">{t("order.returnForm.items")}</legend>
        <h2 className="text-lg font-bold">{t("order.returnForm.step1")}</h2>
        {items.map((i) => (
          <div key={i.id} className={`grid gap-2 rounded-xl border p-3 ${(qty[i.id] ?? 0) > 0 ? "border-leaf-500 bg-leaf-50" : "border-line"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="min-w-0 text-sm"><b>{i.name}</b> <span className="text-ink-faint">· {i.label}</span>
                {i.max === 0 && <span className="block text-xs text-ink-faint">{t("order.returnForm.inAnother")}</span>}</span>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-ink-soft">{t("order.returnForm.qty")}</span>
                <select className="input w-20 py-1.5" value={qty[i.id] ?? 0} disabled={i.max === 0}
                  onChange={(e) => setQty((q) => ({ ...q, [i.id]: Number(e.target.value) }))} aria-label={t("order.returnForm.qtyAria", { name: i.name })}>
                  {Array.from({ length: i.max + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
            {type === "EXCHANGE" && (qty[i.id] ?? 0) > 0 && (
              <label className="grid gap-1 text-sm">
                <span className="label">{t("order.returnForm.swapFor")}</span>
                {i.exchange.length === 0 ? (
                  <span className="text-ink-soft">{t("order.returnForm.noSwap")}</span>
                ) : (
                  <select className="input min-w-0 max-w-full" value={swap[i.id] ?? ""} onChange={(e) => setSwap((s) => ({ ...s, [i.id]: e.target.value }))}>
                    <option value="">{t("order.returnForm.choosePack")}</option>
                    {i.exchange.map((x) => <option key={x.variantId} value={x.variantId}>{x.name} · {inr(x.pricePaise)}</option>)}
                  </select>
                )}
              </label>
            )}
          </div>
        ))}
      </fieldset>

      <fieldset className="card grid gap-3 p-5">
        <legend className="sr-only">{t("order.returnForm.reason")}</legend>
        <h2 className="text-lg font-bold">{t("order.returnForm.step2")}</h2>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("order.returnForm.reason")}>
          {reasons.map((x) => (
            <label key={x.key} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${reason === x.key ? "border-leaf-500 bg-leaf-50" : "border-line"}`}>
              <input type="radio" name="reason" value={x.key} checked={reason === x.key} onChange={() => { setReason(x.key); if (!x.types.includes(type)) setType(x.types[0]); }} className="mt-0.5" />
              <span>{x.label}{x.photo && <span className="block text-xs text-ink-faint">{t("order.returnForm.photoNeeded")}</span>}</span>
            </label>
          ))}
        </div>
        {reason === "CHANGED_MIND" && (
          <div className="grid gap-2 rounded-xl bg-grain-50 p-3 text-sm">
            <p>{rich(t("order.returnForm.unopenedNote", { fee: inr(pickupFeePaise) }), { unopened: <b>{t("order.returnForm.unopenedWord")}</b> })}</p>
            <label className="flex items-start gap-2"><input type="checkbox" checked={unopened} onChange={(e) => setUnopened(e.target.checked)} className="mt-0.5" /> {t("order.returnForm.unopenedCheck")}</label>
          </div>
        )}
        <label className="grid gap-1">
          <span className="label">{t("order.returnForm.more")}</span>
          <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder={t("order.returnForm.morePlaceholder")} />
        </label>
        <div className="grid gap-2">
          <span className="text-sm">{t("order.returnForm.photos")} <span className="text-ink-faint">{t(r?.photo ? "order.returnForm.photosHintNeeded" : "order.returnForm.photosHintOptional", { count: maxPhotos })}</span></span>
          <div className="flex flex-wrap gap-2">
            {photos.map((p, n) => (
              <div key={p.url} className="relative h-20 w-20 overflow-hidden rounded-lg border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={t("order.returnForm.photoAlt", { n: n + 1 })} className="h-full w-full object-cover" />
                <button type="button" aria-label={t("order.returnForm.removePhoto", { n: n + 1 })} onClick={() => setPhotos((ps) => ps.filter((x) => x !== p))}
                  className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-ink/70 text-xs text-white">×</button>
              </div>
            ))}
            {photos.length < maxPhotos && (
              <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border border-dashed border-leaf-500 text-2xl text-leaf-700 hover:bg-leaf-50">
                +<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={pick} className="sr-only" aria-label={t("order.returnForm.addPhotos")} />
              </label>
            )}
          </div>
        </div>
      </fieldset>

      <fieldset className="card grid gap-3 p-5">
        <legend className="sr-only">{t("order.returnForm.wouldLike")}</legend>
        <h2 className="text-lg font-bold">{t("order.returnForm.step3")}</h2>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("order.returnForm.typeAria")}>
          {(["RETURN", "REPLACEMENT", "EXCHANGE"] as const).map((k) => {
            const ok = allowedTypes.includes(k);
            return (
              <label key={k} className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${!ok ? "cursor-not-allowed opacity-50" : "cursor-pointer"} ${type === k ? "border-leaf-500 bg-leaf-50" : "border-line"}`}>
                <input type="radio" name="type" value={k} checked={type === k} disabled={!ok} onChange={() => setType(k)} className="mt-0.5" />
                <span><b>{t(`order.returnType.${k}`)}</b><span className="block text-xs text-ink-soft">{t(`order.returnForm.hint.${k}`)}</span></span>
              </label>
            );
          })}
        </div>
        {type === "EXCHANGE" && (
          <p className="rounded-xl bg-leaf-50 p-3 text-sm">{rich(t("order.returnForm.exchangeNote"), { same: <b>{t("order.returnForm.samePrice")}</b> })}</p>
        )}
        {type === "RETURN" && (
          <div className="grid gap-2">
            <span className="label">{t("order.returnForm.refundTo")}</span>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("order.returnForm.refundAria")}>
              {cod ? (
                <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${resolution === "REFUND_BANK" ? "border-leaf-500 bg-leaf-50" : "border-line"}`}>
                  <input type="radio" name="resolution" checked={resolution === "REFUND_BANK"} onChange={() => setResolution("REFUND_BANK")} className="mt-0.5" />
                  <span><b>{t("order.returnForm.myUpi")}</b><span className="block text-xs text-ink-soft">{t("order.returnForm.myUpiNote")}</span></span>
                </label>
              ) : (
                <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${resolution === "REFUND_SOURCE" ? "border-leaf-500 bg-leaf-50" : "border-line"}`}>
                  <input type="radio" name="resolution" checked={resolution === "REFUND_SOURCE"} onChange={() => setResolution("REFUND_SOURCE")} className="mt-0.5" />
                  <span><b>{t("order.returnForm.original")}</b><span className="block text-xs text-ink-soft">{t("order.returnForm.originalNote")}</span></span>
                </label>
              )}
              <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${resolution === "POINTS" ? "border-leaf-500 bg-leaf-50" : "border-line"}`}>
                <input type="radio" name="resolution" checked={resolution === "POINTS"} onChange={() => setResolution("POINTS")} className="mt-0.5" />
                <span><b>{t("order.returnForm.pointsBonus", { pct: pointsBonusPct })}</b><span className="block text-xs text-ink-soft">{t("order.returnForm.pointsNote")}</span></span>
              </label>
            </div>
            {resolution === "REFUND_BANK" && (
              <label className="grid gap-1">
                <span className="label">{t("order.returnForm.upiLabel")}</span>
                <input className="input" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="yourname@okbank" autoComplete="off" inputMode="email" maxLength={256} aria-describedby="upi-hint" />
                <span id="upi-hint" className="text-xs text-ink-faint">{t("order.returnForm.upiHint")}</span>
              </label>
            )}
            {chosen.length > 0 && (
              <p className="tnum text-sm" aria-live="polite">
                {t("order.returnForm.estimate")} <b>{resolution === "POINTS" ? t("order.returnForm.points", { count: Math.floor((estimate / 100) * (1 + pointsBonusPct / 100)) }) : inr(estimate)}</b>
                <span className="block text-xs text-ink-faint">{t("order.returnForm.estimateNote")}</span>
              </p>
            )}
          </div>
        )}
      </fieldset>

      {typeof state === "object" && "error" in state && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={sending}>{sending ? t("order.returnForm.sending") : t("order.returnForm.send")}</button>
        <Link href={`/order/${orderNumber}`} className="btn-ghost">{t("common.cancel")}</Link>
      </div>
    </form>
  );
}
