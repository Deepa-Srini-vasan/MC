"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { fillFromPlace, placeLabel, type PincodePlace } from "@/components/address/pincodePlace";
import { useRouter } from "next/navigation";
import { rupees } from "@/lib/core/money";
import { findCustomerByPhone, previewManualOrder, createManualOrder, type ManualPreview } from "../../../orderActions";

export type VariantOption = { id: string; name: string; label: string; sku: string; pricePaise: number; mrpPaise: number; stock: number };

type Address = { name: string; phone: string; line1: string; line2: string; city: string; state: string; pincode: string };
type SavedAddress = Address & { id: string; isDefault: boolean };
const EMPTY_ADDRESS: Address = { name: "", phone: "", line1: "", line2: "", city: "", state: "Tamil Nadu", pincode: "" };

export function NewOrderForm({ variants, states }: { variants: VariantOption[]; states: string[] }) {
  const router = useRouter();
  const byId = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);

  // Customer
  const [phone, setPhone] = useState("");
  const [customer, setCustomer] = useState<null | { found: boolean; phone: string }>(null);
  const [lookupError, setLookupError] = useState("");
  const [looking, startLookup] = useTransition();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const [address, setAddress] = useState<Address>(EMPTY_ADDRESS);
  const [saveAddress, setSaveAddress] = useState(true);

  // Items
  const [lines, setLines] = useState<{ variantId: string; qty: number }[]>([]);
  const [search, setSearch] = useState("");

  // Payment & extras
  const [payment, setPayment] = useState<"COD" | "PAID">("COD");
  const [paidVia, setPaidVia] = useState<"UPI" | "Bank transfer" | "Cash">("UPI");
  const [paymentRef, setPaymentRef] = useState("");
  const [coupon, setCoupon] = useState("");
  const [source, setSource] = useState<"PHONE" | "WHATSAPP" | "STORE">("PHONE");
  const [confirmNow, setConfirmNow] = useState(true);
  const [note, setNote] = useState("");

  const [preview, setPreview] = useState<ManualPreview | null>(null);
  const [error, setError] = useState("");
  const [submitting, startSubmit] = useTransition();
  const reqId = useRef(0);
  // Pincode → city/state/area suggestions, only when staff type a pincode (picking a saved address keeps it as saved).
  const [place, setPlace] = useState<PincodePlace | null>(null);
  const autoCity = useRef(new Set<string>());
  const onPincode = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pin = e.target.value.replace(/\D/g, "").slice(0, 6);
    setAddress((a) => ({ ...a, pincode: pin }));
    if (!/^[1-9]\d{5}$/.test(pin)) return setPlace(null);
    fetch(`/api/pincode?pin=${pin}`)
      .then((r) => r.json())
      .then((j: { place?: PincodePlace }) => {
        if (!j.place) return;
        setPlace(j.place);
        setAddress((a) => (a.pincode === pin ? { ...a, ...fillFromPlace(a, j.place, states, autoCity.current) } : a));
      })
      .catch(() => {});
  };

  function lookup() {
    setLookupError("");
    startLookup(async () => {
      const r = await findCustomerByPhone(phone);
      if ("error" in r) {
        setCustomer(null);
        setLookupError(r.error);
        return;
      }
      setCustomer({ found: r.found, phone: r.phone });
      setPhone(r.phone);
      setName(r.name);
      setEmail(r.email);
      setSaved(r.addresses);
      const def = r.addresses[0];
      setAddress(def ? { name: def.name, phone: def.phone, line1: def.line1, line2: def.line2, city: def.city, state: def.state, pincode: def.pincode } : { ...EMPTY_ADDRESS, name: r.name, phone: r.phone });
      setSaveAddress(!def);
    });
  }

  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return variants.filter((v) => `${v.name} ${v.label} ${v.sku}`.toLowerCase().includes(q)).slice(0, 12);
  }, [search, variants]);

  function addLine(id: string) {
    setLines((ls) => (ls.some((l) => l.variantId === id) ? ls.map((l) => (l.variantId === id ? { ...l, qty: Math.min(50, l.qty + 1) } : l)) : [...ls, { variantId: id, qty: 1 }]));
    setSearch("");
  }
  const setQty = (id: string, qty: number) => setLines((ls) => ls.map((l) => (l.variantId === id ? { ...l, qty } : l)));
  const removeLine = (id: string) => setLines((ls) => ls.filter((l) => l.variantId !== id));

  // Live price check on the server (same pricing as checkout).
  useEffect(() => {
    if (lines.length === 0) {
      setPreview(null);
      return;
    }
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      try {
        const p = await previewManualOrder({ lines: lines.filter((l) => l.qty > 0), couponCode: coupon.trim() || undefined, payment, pincode: address.pincode.trim() || undefined, phone: customer?.phone });
        if (id === reqId.current) setPreview(p);
      } catch {
        if (id === reqId.current) setPreview(null);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [lines, coupon, payment, address.pincode, customer?.phone]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!customer) return setError("Find the customer by phone number first");
    if (lines.length === 0) return setError("Add at least one product");
    startSubmit(async () => {
      const r = await createManualOrder({
        phone: customer.phone, name, email, lines, address, saveAddress,
        payment, paidVia: payment === "PAID" ? paidVia : undefined, paymentRef: payment === "PAID" ? paymentRef : undefined,
        couponCode: coupon.trim() || undefined, source, confirmNow: payment === "COD" ? confirmNow : undefined, note: note.trim() || undefined,
      });
      if (r.error || !r.id) {
        setError(r.error ?? "Couldn't create the order");
        return;
      }
      router.push(`/admin/orders/${r.id}`);
    });
  }

  const field = (k: keyof Address) => ({ value: address[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setAddress((a) => ({ ...a, [k]: e.target.value })) });

  return (
    <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[1fr_360px]">
      <div className="grid content-start gap-6">
        {/* 1. Customer */}
        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">1. Customer</h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <label htmlFor="no-phone" className="label">Customer mobile number</label>
              <input
                id="no-phone" className="input tnum" inputMode="tel" autoComplete="off" placeholder="10-digit mobile" value={phone}
                onChange={(e) => { setPhone(e.target.value); setCustomer(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); lookup(); } }}
              />
            </div>
            <button type="button" className="btn-ghost" onClick={lookup} disabled={looking || !phone.trim()}>{looking ? "Finding…" : "Find customer"}</button>
          </div>
          {lookupError && <p role="alert" className="text-sm text-red-700">{lookupError}</p>}
          {customer && (
            <>
              <p className="text-sm text-ink-soft">{customer.found ? "Existing customer." : "New customer. An account will be created with this number."}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="no-name" className="label">Customer name</label>
                  <input id="no-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
                </div>
                <div>
                  <label htmlFor="no-email" className="label">Email (optional)</label>
                  <input id="no-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
                </div>
              </div>
            </>
          )}
        </section>

        {/* 2. Items */}
        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">2. Products</h2>
          <div className="relative">
            <label htmlFor="no-search" className="label">Add a product</label>
            <input id="no-search" className="input" placeholder="Search by name or SKU" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
            {results.length > 0 && (
              <ul className="absolute z-10 mt-1 max-h-80 w-full overflow-auto rounded-lg border border-line bg-white shadow-lg" role="listbox" aria-label="Matching products">
                {results.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button" role="option" aria-selected={false} disabled={v.stock <= 0} onClick={() => addLine(v.id)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-leaf-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>{v.name}<span className="block text-xs text-ink-faint">{v.label} · <span className="font-mono">{v.sku}</span></span></span>
                      <span className="tnum shrink-0 text-right">{rupees(v.pricePaise)}<span className={`block text-xs ${v.stock <= 0 ? "text-red-700" : "text-ink-faint"}`}>{v.stock <= 0 ? "Out of stock" : `${v.stock} in stock`}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {search.trim() && results.length === 0 && <p className="mt-1 text-sm text-ink-soft">No active products match “{search}”.</p>}
          </div>
          {lines.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                  <tr><th className="py-2">Item</th><th className="text-right">Price</th><th className="w-24 text-right">Qty</th><th className="text-right">Amount</th><th className="w-10"><span className="sr-only">Remove</span></th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {lines.map((l) => {
                    const v = byId.get(l.variantId);
                    if (!v) return null;
                    return (
                      <tr key={l.variantId}>
                        <td className="py-2">{v.name}<span className="block text-xs text-ink-faint">{v.label} · {v.stock} in stock</span></td>
                        <td className="tnum text-right">{rupees(v.pricePaise)}</td>
                        <td className="text-right">
                          <label htmlFor={`qty-${v.id}`} className="sr-only">Quantity of {v.name} {v.label}</label>
                          <input
                            id={`qty-${v.id}`} type="number" min={1} max={Math.min(50, v.stock)} className="input tnum w-20 py-1.5 text-right" value={l.qty || ""}
                            onChange={(e) => setQty(v.id, Math.max(0, Math.min(50, Math.floor(Number(e.target.value) || 0))))}
                          />
                        </td>
                        <td className="tnum text-right">{rupees(v.pricePaise * l.qty)}</td>
                        <td className="text-right"><button type="button" onClick={() => removeLine(v.id)} className="px-2 text-red-700" aria-label={`Remove ${v.name} ${v.label}`}>✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-ink-soft">No products added yet.</p>
          )}
        </section>

        {/* 3. Address */}
        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">3. Delivery address</h2>
          {saved.length > 0 && (
            <div>
              <label htmlFor="no-saved" className="label">Saved addresses</label>
              <select
                id="no-saved" className="input"
                onChange={(e) => {
                  const a = saved.find((s) => s.id === e.target.value);
                  if (a) { setAddress({ name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode }); setSaveAddress(false); }
                  else { setAddress({ ...EMPTY_ADDRESS, name, phone: customer?.phone ?? "" }); setSaveAddress(true); }
                }}
              >
                {saved.map((a) => <option key={a.id} value={a.id}>{a.isDefault ? "Default · " : ""}{a.line1}, {a.city} {a.pincode}</option>)}
                <option value="">New address…</option>
              </select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="na-name" className="label">Recipient name</label><input id="na-name" className="input" required maxLength={80} {...field("name")} /></div>
            <div><label htmlFor="na-phone" className="label">Delivery mobile</label><input id="na-phone" className="input tnum" inputMode="tel" required {...field("phone")} /></div>
            <div className="sm:col-span-2"><label htmlFor="na-l1" className="label">House / street</label><input id="na-l1" className="input" required maxLength={160} {...field("line1")} /></div>
            <div className="sm:col-span-2"><label htmlFor="na-l2" className="label">Area / landmark (optional)</label><input id="na-l2" className="input" maxLength={160} {...field("line2")} list={place?.areas.length ? "na-areas" : undefined} />
              {!!place?.areas.length && <datalist id="na-areas">{place.areas.map((x) => <option key={x} value={x} />)}</datalist>}</div>
            <div><label htmlFor="na-city" className="label">City</label><input id="na-city" className="input" required {...field("city")} /></div>
            <div>
              <label htmlFor="na-pin" className="label">Pincode</label>
              <input id="na-pin" className="input tnum" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required aria-describedby="na-pin-note" value={address.pincode} onChange={onPincode} />
              {placeLabel(place) && <p className="mt-1 text-xs text-ink-soft">📍 {placeLabel(place)}</p>}
              {preview?.pincodeNote && <p id="na-pin-note" className={`mt-1 text-xs ${/don't|valid/.test(preview.pincodeNote) ? "text-red-700" : "text-ink-soft"}`}>{preview.pincodeNote}</p>}
            </div>
            <div className="sm:col-span-2"><label htmlFor="na-state" className="label">State</label>
              <select id="na-state" className="input" {...field("state")}>{states.map((s) => <option key={s}>{s}</option>)}</select></div>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} /> Save this address to the customer&apos;s account</label>
        </section>
      </div>

      {/* 4. Payment & summary */}
      <div className="grid content-start gap-6">
        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">4. Payment</h2>
          <fieldset className="grid gap-2">
            <legend className="label">How is the customer paying?</legend>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="payment" checked={payment === "COD"} onChange={() => setPayment("COD")} /> Cash on delivery</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="payment" checked={payment === "PAID"} onChange={() => setPayment("PAID")} /> Paid already (UPI / bank / cash)</label>
          </fieldset>
          {payment === "PAID" ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="np-via" className="label">Paid by</label>
                <select id="np-via" className="input" value={paidVia} onChange={(e) => setPaidVia(e.target.value as typeof paidVia)}>
                  <option>UPI</option><option>Bank transfer</option><option>Cash</option>
                </select>
              </div>
              <div>
                <label htmlFor="np-ref" className="label">Reference{paidVia === "Cash" ? " (optional)" : ""}</label>
                <input id="np-ref" className="input" placeholder="UTR / txn ID" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} maxLength={80} />
              </div>
              <p className="col-span-2 text-xs text-ink-faint">Check the money has arrived before saving. The order is confirmed straight away.</p>
            </div>
          ) : (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={confirmNow} onChange={(e) => setConfirmNow(e.target.checked)} />
              <span>Customer confirmed the order with me. Mark it Confirmed (skips the “reply YES” COD step).</span>
            </label>
          )}
          <div>
            <label htmlFor="np-coupon" className="label">Coupon (optional)</label>
            <input id="np-coupon" className="input uppercase" value={coupon} onChange={(e) => setCoupon(e.target.value)} maxLength={30} aria-describedby="np-coupon-note" />
            {preview?.couponError && <p id="np-coupon-note" className="mt-1 text-xs text-red-700">{preview.couponError}</p>}
            {preview?.couponApplied && <p id="np-coupon-note" className="mt-1 text-xs text-leaf-700">{preview.couponApplied} applied</p>}
          </div>
          <div>
            <label htmlFor="np-source" className="label">Order came by</label>
            <select id="np-source" className="input" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="PHONE">Phone call</option><option value="WHATSAPP">WhatsApp</option><option value="STORE">Store / walk-in</option>
            </select>
          </div>
          <div>
            <label htmlFor="np-note" className="label">Note (optional)</label>
            <input id="np-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. deliver after 5 pm" />
          </div>
        </section>

        <section className="card grid gap-3 p-5 text-sm" aria-live="polite">
          <h2 className="font-bold">Summary</h2>
          {!preview && <p className="text-ink-soft">Add products to see the total.</p>}
          {preview && (
            <>
              {preview.problems.length > 0 && <ul className="grid gap-1 rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">{preview.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              <dl className="tnum grid gap-1">
                <div className="flex justify-between"><dt>Subtotal</dt><dd>{rupees(preview.subtotalPaise)}</dd></div>
                {preview.discountPaise > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>−{rupees(preview.discountPaise)}</dd></div>}
                <div className="flex justify-between"><dt>Shipping</dt><dd>{preview.shippingPaise ? rupees(preview.shippingPaise) : "Free"}</dd></div>
                {preview.codFeePaise > 0 && <div className="flex justify-between"><dt>COD fee</dt><dd>{rupees(preview.codFeePaise)}</dd></div>}
                <div className="flex justify-between border-t border-line pt-1 text-base font-bold"><dt>Total</dt><dd>{rupees(preview.totalPaise)}</dd></div>
                <div className="flex justify-between text-xs text-ink-faint"><dt>GST included</dt><dd>{rupees(preview.taxPaise, { decimals: true })}</dd></div>
              </dl>
              {payment === "COD" && !preview.codAllowed && <p role="alert" className="text-xs text-red-700">{preview.codReason ?? "Cash on delivery isn't available for this order."} Choose “Paid already” and take payment by UPI first.</p>}
            </>
          )}
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}
          <button className="btn-primary" disabled={submitting || !customer || lines.length === 0}>{submitting ? "Creating order…" : "Create order"}</button>
        </section>
      </div>
    </form>
  );
}
