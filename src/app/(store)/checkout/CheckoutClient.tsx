"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCart } from "@/components/cart";
import { useQuote } from "@/components/useQuote";
import { OtpLogin } from "@/components/OtpLogin";
import { OfferNudgeBar } from "@/components/OfferNudgeBar";
import { CartUpsell } from "@/components/CartUpsell";
import { UpdateCartButton } from "@/components/UpdateCartButton";
import { rupees } from "@/lib/core/money";
import { track, toRupees } from "@/lib/marketing/analytics";
import { fillFromPlace, placeLabel, type PincodePlace } from "@/components/address/pincodePlace";
import { CartBoxGroup, groupQuoteLines } from "@/components/boxes/CartBoxGroup";
import { emiFrom, type EmiConfig } from "@/lib/payments/emi";
import { useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import { apiText, msgText, quoteText, rich } from "@/components/cartText";
import { addDays, dayLabel, istParts, timeRange } from "@/lib/shipping/localSlots";
import { HTML_LANG } from "@/i18n/config";

type Addr = { id?: string; name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string };
type CodCheck = {
  available: boolean; advanceRequired: boolean; advancePaise: number; balancePaise: number;
  totalPaise: number; prepaidSavingsPaise: number; message: string | null;
};
/** /api/delivery-slots: our own riders deliver to this pincode, with the slots for the next few days. */
type LocalSlots = { local: boolean; feePaise: number; days: { date: string; slots: { slotId: string; startMin: number; endMin: number; full: boolean }[] }[] };
type Props = {
  user: { phone: string; name: string | null; email: string | null } | null;
  addresses: Addr[];
  states: string[];
  giftWrap: { enabled: boolean; feePaise: number };
  /** Code from a partner's share link (mc_code cookie): applied at the start, removable like any coupon. */
  linkCode?: string | null;
  /** EMI / Pay Later estimates (src/lib/payments/emi.ts); Razorpay's checkout shows the real plans. */
  emi?: EmiConfig;
  /** Admin → Settings "Guest checkout": when false, only OTP login is offered. */
  guestCheckout?: boolean;
  /** False when the store has cash on delivery switched off for every order: the option isn't shown at all. */
  codOffered?: boolean;
};

const EMPTY: Addr = { name: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "" };
const GIFT_MESSAGE_MAX = 200;

export function CheckoutClient({ user, addresses, states, giftWrap, linkCode, emi, guestCheckout = true, codOffered = true }: Props) {
  const router = useRouter();
  const t = useT();
  const { lines, ready, clear } = useCart();
  const [selected, setSelected] = useState<string | "new">(addresses[0]?.id ?? "new");
  const [addr, setAddr] = useState<Addr>(addresses[0] ?? { ...EMPTY, name: user?.name ?? "", phone: user?.phone ?? "" });
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [gstin, setGstin] = useState("");
  const [showGst, setShowGst] = useState(false);
  const [couponInput, setCouponInput] = useState(linkCode ?? "");
  const [coupon, setCoupon] = useState(linkCode ?? "");
  const [method, setMethod] = useState<"ONLINE" | "COD">("ONLINE");
  // Guest checkout: no login, online payment only (src/app/api/orders/route.ts).
  const [guest, setGuest] = useState(false);
  const asGuest = !user && guest && guestCheckout;
  const [guestPhone, setGuestPhone] = useState("");
  const [usePoints, setUsePoints] = useState(false);
  // Store wallet (gift cards, refunds): used first, the rest is paid online or on delivery.
  const [useWallet, setUseWallet] = useState(false);
  const [express, setExpress] = useState(false);
  const [pinInfo, setPinInfo] = useState<{ serviceable: boolean; codAllowed: boolean; etaDays?: number | null; eta: string | null; place?: PincodePlace } | null>(null);
  // Cities we filled from a pincode (a new pincode can replace them, but never a city the customer typed).
  const autoCity = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "You placed a similar order a few minutes ago": shown instead of placing a second one; the customer can go ahead.
  const [similar, setSimilar] = useState<{ number: string; minutes: number } | null>(null);
  const confirmSimilar = useRef(false);
  // High-value COD: a code sent to the delivery number (asked by the server when needed).
  const [codOtp, setCodOtp] = useState<{ phone: string; sent: boolean; code: string; dev?: string } | null>(null);
  // COD availability for this customer and address (checked on the server once the address is complete).
  const [codCheck, setCodCheck] = useState<CodCheck | null>(null);
  const [codNotice, setCodNotice] = useState<string | null>(null);
  // "This is a gift": wrap (fee from store settings), a message card and who it's from. Prices are always left off the packing slip.
  const [isGift, setIsGift] = useState(false);
  const [wrap, setWrap] = useState(giftWrap.enabled);
  const [giftMessage, setGiftMessage] = useState("");
  const [giftFrom, setGiftFrom] = useState(user?.name ?? "");
  const wantsWrap = isGift && wrap && giftWrap.enabled;
  // Local delivery: slots for this pincode (null until checked), the picked "date|slotId", and a nonce to reload them.
  const [localSlots, setLocalSlots] = useState<LocalSlots | null>(null);
  const [slot, setSlot] = useState("");
  const [slotsNonce, setSlotsNonce] = useState(0);

  const { quote, loading, failed, retry } = useQuote(lines, ready, {
    couponCode: coupon || undefined,
    paymentMethod: method,
    pincode: addr.pincode.length === 6 ? addr.pincode : undefined,
    state: addr.state || undefined,
    redeemPoints: usePoints ? 1_000_000 : 0, // the server caps this at what the customer can use
    checkout: true,
    giftWrap: wantsWrap,
    useWallet,
    guest: asGuest,
    express,
  });

  const addressComplete = !!user && /^[1-9]\d{5}$/.test(addr.pincode) && addr.line1.trim().length >= 5;
  const codKey = JSON.stringify([lines, coupon, usePoints, addr.pincode, addr.state, addr.line1, addr.line2, addr.phone, wantsWrap, useWallet, express]);
  useEffect(() => {
    setCodCheck(null);
    if (!ready || !addressComplete || lines.length === 0) return;
    let cancelled = false;
    const t = setTimeout(() => {
      fetch("/api/cart/cod-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines, couponCode: coupon || null, redeemPoints: usePoints ? 1_000_000 : 0, giftWrap: wantsWrap, useWallet, express,
          address: { phone: addr.phone, line1: addr.line1, line2: addr.line2 || null, pincode: addr.pincode, state: addr.state || undefined },
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: CodCheck | null) => { if (!cancelled && j) setCodCheck(j); })
        .catch(() => {});
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codKey, ready, addressComplete]);

  // COD isn't available for this order: switch to online and say why, kindly.
  useEffect(() => {
    if (codCheck && !codCheck.available && method === "COD") {
      setMethod("ONLINE");
      setCodNotice(codCheck.message);
    }
  }, [codCheck, method]);

  useEffect(() => {
    if (addr.pincode.length !== 6) return setPinInfo(null);
    let cancelled = false;
    // Delivery check plus city/state from the India Post directory (or a best guess from the first digits).
    // Suggestions the customer can change; a city they typed is never replaced.
    fetch(`/api/pincode?pin=${addr.pincode}`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        setPinInfo(j);
        if (j?.place) setAddr((a) => ({ ...a, ...fillFromPlace(a, j.place, states, autoCity.current) }));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [addr.pincode, states]);

  useEffect(() => {
    setLocalSlots(null);
    if (!/^[1-9]\d{5}$/.test(addr.pincode)) return;
    let cancelled = false;
    fetch(`/api/delivery-slots?pin=${addr.pincode}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: LocalSlots | null) => {
        if (cancelled || !j) return;
        setLocalSlots(j);
        // Keep the picked slot only while it is still offered and not full.
        setSlot((cur) => (j.local && j.days.some((d) => d.slots.some((x) => `${d.date}|${x.slotId}` === cur && !x.full)) ? cur : ""));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [addr.pincode, slotsNonce]);

  useEffect(() => {
    if (quote && method === "COD" && !quote.codAllowed) setMethod("ONLINE");
  }, [quote, method]);

  // After logging in on this page: pre-fill the delivery mobile, name and email, pick a returning
  // customer's saved address (if they hadn't started typing a new one), and move focus to the address.
  const wasLoggedIn = useRef(!!user);
  useEffect(() => {
    if (!user) return;
    setAddr((a) => (a.phone ? a : { ...a, phone: user.phone }));
    setName((n) => n || user.name || "");
    setEmail((m) => m || user.email || "");
    setGiftFrom((f) => f || user.name || "");
    if (!wasLoggedIn.current) {
      wasLoggedIn.current = true;
      if (addresses.length && selected === "new" && !addr.line1.trim() && !addr.pincode) {
        setSelected(addresses[0].id!);
        setAddr(addresses[0]);
        setTimeout(() => document.getElementById("checkout-address")?.focus(), 50);
      } else {
        setTimeout(() => document.getElementById("a-name")?.focus(), 50);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, addresses]);

  // Analytics: begin_checkout once per visit to this page, when the priced cart first loads (items only, no personal data).
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || !quote || quote.lines.length === 0) return;
    checkoutTracked.current = true;
    track("begin_checkout", {
      currency: "INR",
      value: toRupees(quote.subtotalPaise),
      items: quote.lines.map((l) => ({ item_id: l.variantId, item_name: l.productName, item_variant: l.variantLabel, price: toRupees(l.unitPaise), quantity: l.qty })),
    });
  }, [quote]);

  if (!ready || (loading && !quote)) return <p className="text-ink-soft">{t("checkout.loadingCart")}</p>;
  // No price yet because the request failed: say so, rather than "your cart is empty".
  if (!quote && failed) {
    return (
      <div className="card grid justify-items-center gap-3 p-10 text-center" role="alert">
        <p className="font-semibold">{t("common.networkError")}</p>
        <button type="button" className="btn-primary" onClick={retry}>{t("common.retry")}</button>
      </div>
    );
  }
  if (!quote || quote.lines.length === 0) {
    return (
      <div className="card grid justify-items-center gap-3 p-10 text-center">
        <p className="font-semibold">{t("checkout.emptyCart")}</p>
        <Link href="/c/all" className="btn-primary">{t("checkout.shopAll")}</Link>
      </div>
    );
  }

  // Wallet money used on this order, and what is left to pay online or in cash.
  const walletUsed = useWallet ? quote.wallet?.usedPaise ?? 0 : 0;
  const walletAll = useWallet && !!quote.wallet?.coversAll;
  const payable = quote.totalPaise - walletUsed;
  // Discounts cover the whole order: nothing to pay by any method.
  const nothingToPay = quote.totalPaise === 0;
  const emiMonthly = emi ? emiFrom(payable, emi) : null;
  const financeNote = [emiMonthly ? t("checkout.payment.emiFrom", { amount: rupees(emiMonthly) }) : "", emi?.payLater ? t("checkout.payment.payLater") : ""].filter(Boolean).join(" · ");
  // Item value still needed to reach the store's minimum order (Admin → Settings); 0 when met.
  const belowMin = Math.max(0, (quote.minOrderPaise ?? 0) - quote.subtotalPaise);
  const codOff = asGuest || !quote.codAllowed || pinInfo?.codAllowed === false || (!!codCheck && !codCheck.available);
  // Partial COD: amounts from the server check, against the COD total of the current quote.
  const advance = codCheck?.available && codCheck.advanceRequired && method === "COD"
    ? { now: codCheck.advancePaise, later: Math.max(0, payable - codCheck.advancePaise) }
    : codCheck?.available && codCheck.advanceRequired
      ? { now: codCheck.advancePaise, later: codCheck.balancePaise }
      : null;
  // What a COD shopper saves by paying online: the COD fee plus any online-payment discount.
  const codSavings = method === "COD" ? quote.codFeePaise + (quote.prepaidOfferPaise ?? 0) : 0;

  const removeCode = () => {
    setCoupon("");
    setCouponInput("");
    // Forget a partner link's code too, so it isn't filled in again next time.
    if (linkCode) document.cookie = "mc_code=; Max-Age=0; Path=/; SameSite=Lax";
  };
  const pickAddress = (id: string) => {
    setSelected(id);
    setAddr(id === "new" ? { ...EMPTY, name, phone: user?.phone ?? "" } : addresses.find((a) => a.id === id)!);
  };
  const set = (k: keyof Addr) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setAddr((a) => ({ ...a, [k]: k === "pincode" || k === "phone" ? e.target.value.replace(/\D/g, "") : e.target.value }));

  const isLocal = !!localSlots?.local;
  const todayIst = istParts(new Date()).ymd;
  const slotLabelFor = (date: string, startMin: number, endMin: number) => `${dayLabel(date, HTML_LANG[t.locale])}, ${timeRange(startMin, endMin)}`;
  const pickedSlot = isLocal && slot ? localSlots!.days.flatMap((d) => d.slots.map((x) => ({ ...x, date: d.date }))).find((x) => `${x.date}|${x.slotId}` === slot) : undefined;

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    if (isLocal && !pickedSlot) {
      setError(t("checkout.local.pick"));
      document.getElementById("local-slots")?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    setSimilar(null);
    const goAhead = confirmSimilar.current;
    confirmSimilar.current = false;
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lines, couponCode: coupon || null, paymentMethod: method, name: name.trim() || null, email: email.trim(),
        address: { ...addr, line2: addr.line2 || null }, gstin: showGst ? gstin : "", saveAddress: selected === "new" && !!user,
        guest: asGuest, contactPhone: asGuest ? (isGift ? guestPhone : addr.phone) : null,
        redeemPoints: quote?.points.redeemed ?? 0,
        useWallet,
        codAdvance: method === "COD" && !walletAll && !!codCheck?.advanceRequired,
        gift: isGift ? { wrap: wantsWrap, message: giftMessage.trim() || null, from: giftFrom.trim() || name.trim() || null } : null,
        slot: pickedSlot ? { date: pickedSlot.date, slotId: pickedSlot.slotId } : null,
        express: express && !!quote?.expressOffer,
        confirmSimilar: goAhead,
        codOtp: method === "COD" && codOtp?.code ? codOtp.code : undefined,
      }),
    }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res || !j) {
      setBusy(false);
      return setError(t("common.networkError"));
    }
    if (!res.ok) {
      setBusy(false);
      if (j.code === "similar_order" && typeof j.number === "string") {
        setSimilar({ number: j.number, minutes: Number(j.minutes) || 1 });
        return;
      }
      if (j.code === "COD_OTP_REQUIRED" && typeof j.phone === "string") {
        setCodOtp({ phone: j.phone, sent: false, code: "" });
        confirmSimilar.current = goAhead; // already said "place another": don't ask again after the code
        return;
      }
      if (["otp_wrong", "otp_expired", "otp_too_many_wrong"].includes(j.code) && codOtp) {
        // An expired or used-up code can't be typed again: offer to send a new one.
        setCodOtp({ ...codOtp, code: "", sent: j.code === "otp_wrong" });
        confirmSimilar.current = goAhead;
      }
      if (j.code === "COD_UNAVAILABLE") {
        setCodCheck((c) => ({ ...(c ?? { advancePaise: 0, balancePaise: 0, totalPaise: quote?.totalPaise ?? 0, prepaidSavingsPaise: 0 }), available: false, advanceRequired: false, message: j.error }));
        setMethod("ONLINE");
        setCodNotice(j.error);
        return;
      }
      if (j.code === "ADVANCE_REQUIRED" && quote) {
        // The order total changed since the last check: show the advance option and let the customer confirm.
        setCodCheck((c) => ({ ...(c ?? { prepaidSavingsPaise: 0, message: null }), available: true, advanceRequired: true, advancePaise: j.advancePaise, balancePaise: Math.max(0, payable - j.advancePaise), totalPaise: quote.totalPaise }));
      }
      if (["slot_full", "slot_closed", "slots_changed", "slot_required"].includes(j.code)) {
        // Reload the slots (and the price: the quote follows the pincode) and let the customer pick again.
        setSlot("");
        setSlotsNonce((n) => n + 1);
      }
      if (j.code === "ADVANCE_REQUIRED" && quote) {
        return setError(t("checkout.advanceRequired", { now: rupees(j.advancePaise), later: rupees(Math.max(0, payable - j.advancePaise)) }));
      }
      const msg = apiText(t, j, t("checkout.error"));
      return setError(msg === j.error ? quoteText(t, msg) : msg);
    }
    clear();
    router.push(j.next);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
      <div className="grid content-start gap-6">
        <section className="card grid gap-4 p-5 sm:p-6">
          <h2 className="flex items-center gap-3 text-lg font-bold"><Step n={1} done={!!user || asGuest} /> {t("checkout.mobile.title")}</h2>
          {user ? (
            <p className="text-sm">{rich(t("checkout.mobile.verified"), { phone: <b className="tnum">+91 {user.phone}</b> })}</p>
          ) : (
            <>
              <p className="text-sm text-ink-soft">
                <b className="text-ink">{t("checkout.mobile.pitchBold")}</b> {t("checkout.mobile.pitch")}
              </p>
              <div className="max-w-sm"><OtpLogin onDone={() => router.refresh()} /></div>
              {asGuest ? (
                <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm" role="status">
                  {t("checkout.guest.note")}{" "}
                  <button type="button" className="font-semibold text-leaf-800 underline" onClick={() => setGuest(false)}>{t("checkout.guest.back")}</button>
                </p>
              ) : guestCheckout && (
                <div className="grid max-w-sm gap-2">
                  <p className="text-center text-xs uppercase tracking-wide text-ink-faint">{t("checkout.guest.or")}</p>
                  <button type="button" className="btn-ghost w-full" onClick={() => { setGuest(true); setMethod("ONLINE"); setUseWallet(false); setUsePoints(false); }}>
                    {t("checkout.guest.continue")} <span className="text-xs font-normal text-ink-soft">· {t("checkout.guest.continueSub")}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {(user || asGuest) && (
          <form id="checkout" onSubmit={placeOrder} className="grid gap-6">
            <section className="card grid gap-4 p-5 sm:p-6">
              <h2 className="flex items-center gap-3 text-lg font-bold"><Step n={2} /> {t("checkout.address.title")}</h2>
              {addresses.length > 0 && (
                <div className="grid gap-2" id="checkout-address" tabIndex={-1} role="radiogroup" aria-label={t("checkout.address.saved")}>
                  {addresses.map((a) => (
                    <label key={a.id} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${selected === a.id ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
                      <input type="radio" name="addr" checked={selected === a.id} onChange={() => pickAddress(a.id!)} className="mt-1 accent-leaf-700" />
                      <span><b>{a.name}</b> · {a.phone}<br />{a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} {a.pincode}</span>
                    </label>
                  ))}
                  <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${selected === "new" ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
                    <input type="radio" name="addr" checked={selected === "new"} onChange={() => pickAddress("new")} className="accent-leaf-700" />
                    {t("checkout.address.addNew")}
                  </label>
                </div>
              )}
              {selected === "new" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id="a-name" label={isGift ? t("checkout.address.recipientName") : t("checkout.address.fullName")}><input id="a-name" className="input" value={addr.name} onChange={set("name")} required minLength={2} autoComplete={isGift ? "off" : "name"} /></Field>
                  <Field id="a-phone" label={isGift ? t("checkout.address.recipientMobile") : t("checkout.address.mobile")}><input id="a-phone" className="input" inputMode="numeric" maxLength={10} minLength={10} pattern="[6-9][0-9]{9}" title={t("checkout.address.mobileTitle")} value={addr.phone} onChange={set("phone")} required autoComplete={isGift ? "off" : "tel-national"} /></Field>
                  <Field id="a-pin" label={t("checkout.address.pincode")} hint={t("checkout.address.pincodeHint")}>
                    <input id="a-pin" className="input tnum" inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" title={t("checkout.address.pincodeTitle")} value={addr.pincode} onChange={set("pincode")} required autoComplete="postal-code" aria-describedby="a-pin-status" />
                  </Field>
                  <Field id="a-city" label={t("checkout.address.city")}><input id="a-city" className="input" value={addr.city} onChange={set("city")} required minLength={2} autoComplete="address-level2" /></Field>
                  <Field id="a-state" label={t("checkout.address.state")} wide>
                    <select id="a-state" className="input" value={addr.state} onChange={set("state")} required autoComplete="address-level1">
                      <option value="" disabled>{t("checkout.address.chooseState")}</option>
                      {states.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </Field>
                  <Field id="a-l1" label={t("checkout.address.line1")} wide><input id="a-l1" className="input" value={addr.line1} onChange={set("line1")} required minLength={5} autoComplete="address-line1" /></Field>
                  <Field id="a-l2" label={t("checkout.address.line2")} wide hint={pinInfo?.place?.areas.length ? t("checkout.address.areaHint") : undefined}>
                    <input id="a-l2" className="input" value={addr.line2 ?? ""} onChange={set("line2")} autoComplete="address-line2" list={pinInfo?.place?.areas.length ? "a-l2-areas" : undefined} />
                    {!!pinInfo?.place?.areas.length && <datalist id="a-l2-areas">{pinInfo.place.areas.map((x) => <option key={x} value={x} />)}</datalist>}
                  </Field>
                </div>
              )}
              <p id="a-pin-status" className="text-sm" aria-live="polite">
                {selected === "new" && placeLabel(pinInfo?.place) && <span className="mr-2 text-ink-soft">📍 {placeLabel(pinInfo?.place)} ·</span>}
                {pinInfo && !pinInfo.serviceable
                  ? <span className="text-red-700">{t("checkout.address.notServiceable")}</span>
                  : isLocal ? <span className="text-leaf-700">{t("checkout.local.pinNote")}</span>
                  : pinInfo?.etaDays ? <span className="text-leaf-700">{rich(t("checkout.address.eta"), { date: <b>{formatDate(Date.now() + pinInfo.etaDays * 86_400_000, t.locale, { weekday: "short", day: "numeric", month: "short" })}</b> })}</span>
                  : pinInfo?.eta ? <span className="text-leaf-700">{rich(t("checkout.address.eta"), { date: <b>{pinInfo.eta}</b> })}</span> : null}
              </p>
              <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                {asGuest && isGift && (
                  <Field id="c-phone" label={t("checkout.guest.yourMobile")}>
                    <input id="c-phone" className="input" inputMode="numeric" maxLength={10} minLength={10} pattern="[6-9][0-9]{9}" title={t("checkout.address.mobileTitle")} value={guestPhone} onChange={(e) => setGuestPhone(e.target.value.replace(/\D/g, ""))} required autoComplete="tel-national" />
                  </Field>
                )}
                <Field id="c-name" label={t("checkout.address.yourName")} hint={isGift ? t("checkout.address.yourNameHintGift") : t("checkout.address.yourNameHint")}>
                  <input id="c-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
                </Field>
                <Field id="c-email" label={t("checkout.address.email")}><input id="c-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={120} /></Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showGst} onChange={(e) => setShowGst(e.target.checked)} className="accent-leaf-700" />
                {t("checkout.address.needGst")}
              </label>
              {showGst && (
                <Field id="gst" label={t("checkout.address.gstin")}><input id="gst" className="input font-mono uppercase" maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="33ABCDE1234F1Z5" /></Field>
              )}
            </section>

            {!isLocal && quote?.expressOffer && (
              <section className="card grid gap-3 p-5 sm:p-6" aria-labelledby="speed-h">
                <h2 id="speed-h" className="text-lg font-bold">{t("checkout.speed.title")}</h2>
                <div role="radiogroup" aria-labelledby="speed-h" className="grid gap-2 sm:grid-cols-2">
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${!express ? "border-leaf-600 bg-leaf-50" : "border-line"}`}>
                    <input type="radio" name="speed" checked={!express} onChange={() => setExpress(false)} className="mt-1 accent-leaf-700" />
                    <span><b>{t("checkout.speed.standard")}</b><span className="block text-xs text-ink-soft">{t("checkout.speed.standardSub")}</span></span>
                  </label>
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${express ? "border-leaf-600 bg-leaf-50" : "border-line"}`}>
                    <input type="radio" name="speed" checked={express} onChange={() => setExpress(true)} className="mt-1 accent-leaf-700" />
                    <span>
                      <b>{t("checkout.speed.express")}</b> <span className="tnum text-ink-soft">· +{rupees(quote.expressOffer.feePaise)}</span>
                      <span className="block text-xs text-ink-soft">{quote.expressOffer.etaDays ? t("checkout.speed.expressDays", { count: quote.expressOffer.etaDays }) : t("checkout.speed.expressSub")}</span>
                    </span>
                  </label>
                </div>
              </section>
            )}

            {isLocal && localSlots && (
              <section className="card grid gap-3 p-5 sm:p-6" aria-labelledby="local-h">
                <h2 id="local-h" className="flex items-center gap-3 text-lg font-bold"><span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-leaf-100 text-sm">🛵</span>{t("checkout.local.title")}</h2>
                <p className="text-sm text-ink-soft">{t("checkout.local.sub")}</p>
                <div id="local-slots" tabIndex={-1} role="radiogroup" aria-labelledby="local-h" className="grid gap-3">
                  {localSlots.days.map((d) => (
                    <div key={d.date} className="grid gap-1.5">
                      <p className="text-sm font-bold">{d.date === todayIst ? `${t("checkout.local.today")} · ` : d.date === addDays(todayIst, 1) ? `${t("checkout.local.tomorrow")} · ` : ""}{dayLabel(d.date, HTML_LANG[t.locale])}</p>
                      <div className="flex flex-wrap gap-2">
                        {d.slots.map((x) => {
                          const v = `${d.date}|${x.slotId}`;
                          const on = slot === v;
                          return (
                            <label key={v} className={`flex min-h-11 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold ${x.full ? "cursor-not-allowed border-line bg-line/40 text-ink-faint line-through" : on ? "cursor-pointer border-leaf-700 bg-leaf-700 text-white" : "cursor-pointer border-line hover:border-leaf-500"}`}>
                              <input type="radio" name="slot" value={v} checked={on} disabled={x.full} onChange={() => { setSlot(v); setError(null); }} className="sr-only" />
                              <span className="tnum">{timeRange(x.startMin, x.endMin)}</span>
                              {x.full && <span className="text-xs no-underline">· {t("checkout.local.full")}</span>}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                {pickedSlot && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm font-semibold text-leaf-800" role="status">{t("checkout.local.chosen", { slot: slotLabelFor(pickedSlot.date, pickedSlot.startMin, pickedSlot.endMin) })}</p>}
              </section>
            )}

            <section className={`card grid gap-3 p-5 sm:p-6 ${isGift ? "border-leaf-500" : ""}`} aria-labelledby="gift-h">
              <h2 id="gift-h" className="sr-only">{t("checkout.gift.heading")}</h2>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={isGift} onChange={(e) => setIsGift(e.target.checked)} className="mt-1 accent-leaf-700" />
                <span>
                  <b className="block font-display text-lg font-bold tracking-tight"><span aria-hidden>🎁 </span>{t("checkout.gift.isGift")}</b>
                  <span className="text-sm text-ink-soft">
                    {giftWrap.enabled ? t("checkout.gift.subWrapped") : t("checkout.gift.sub")}
                  </span>
                </span>
              </label>
              {isGift && (
                <div className="grid gap-3 border-t border-line pt-3">
                  {giftWrap.enabled && (
                    <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${wrap ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
                      <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} className="mt-0.5 accent-leaf-700" />
                      <span><b>{t("checkout.gift.wrap")}</b> <span className="tnum text-ink-soft">· {giftWrap.feePaise > 0 ? `+${rupees(giftWrap.feePaise)}` : t("checkout.summary.free")}</span>
                        <span className="block text-xs text-ink-soft">{t("checkout.gift.wrapNote")}</span></span>
                    </label>
                  )}
                  <div>
                    <label htmlFor="g-msg" className="label">{t("checkout.gift.message")}</label>
                    <textarea id="g-msg" className="input min-h-24" rows={3} maxLength={GIFT_MESSAGE_MAX} value={giftMessage}
                      onChange={(e) => setGiftMessage(e.target.value.slice(0, GIFT_MESSAGE_MAX))} aria-describedby="g-msg-count"
                      placeholder={t("checkout.gift.messagePlaceholder")} />
                    <p id="g-msg-count" className="tnum mt-1 text-right text-xs text-ink-faint">{giftMessage.length}/{GIFT_MESSAGE_MAX}</p>
                  </div>
                  <Field id="g-from" label={t("checkout.gift.from")} hint={t("checkout.gift.fromHint")}>
                    <input id="g-from" className="input" value={giftFrom} onChange={(e) => setGiftFrom(e.target.value)} maxLength={60} placeholder={t("checkout.gift.fromPlaceholder")} />
                  </Field>
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" checked readOnly disabled className="mt-0.5 accent-leaf-700" aria-describedby="g-hide-note" />
                    <span><b>{t("checkout.gift.hidePrices")}</b>
                      <span id="g-hide-note" className="block text-xs text-ink-soft">{t("checkout.gift.hidePricesNote")}</span></span>
                  </label>
                  {method === "COD" && (
                    <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700" role="status">
                      {t("checkout.gift.codWarning")}
                    </p>
                  )}
                </div>
              )}
            </section>

            <section className="card grid gap-3 p-5 sm:p-6">
              <h2 className="flex items-center gap-3 text-lg font-bold"><Step n={3} /> {t("checkout.payment.title")}</h2>
              {walletAll ? (
                <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm" role="status">
                  <b>{t("checkout.payment.walletAllBold")}</b> {t("checkout.payment.walletAll")}
                </p>
              ) : (<>
              {walletUsed > 0 && (
                <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm" role="status">
                  {rich(t("checkout.payment.walletPart"), { used: rupees(walletUsed, { decimals: true }), rest: <b className="tnum">{rupees(payable, { decimals: true })}</b> })}
                </p>
              )}
              <PayOption checked={method === "ONLINE"} onChange={() => setMethod("ONLINE")} title={t("checkout.payment.online")}
                sub={`${(quote.prepaidOfferPaise ?? 0) > 0 ? t("checkout.payment.onlineSubOffer", { amount: rupees(quote.prepaidOfferPaise ?? 0) }) : t("checkout.payment.onlineSub")}${financeNote ? ` · ${financeNote}` : ""}`} />
              {codOffered && <PayOption
                checked={method === "COD"}
                onChange={() => { setMethod("COD"); setCodNotice(null); }}
                disabled={codOff}
                title={advance ? t("checkout.payment.codAdvanceTitle") : t("checkout.payment.cod")}
                sub={asGuest
                  ? t("checkout.guest.codOff")
                  : !quote.codAllowed || pinInfo?.codAllowed === false
                  ? t("checkout.payment.codOffPincode")
                  : codCheck && !codCheck.available
                    ? t("checkout.payment.codOffOrder")
                    : advance
                      ? t("checkout.payment.codAdvanceSub", { now: rupees(advance.now), later: rupees(advance.later) })
                      : t("checkout.payment.codSub")}
              />}
              {method === "COD" && advance && (
                <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-ink-soft" role="status">
                  {msgText(t, codCheck?.message)} {t("checkout.payment.advanceNote")}
                </p>
              )}
              {codNotice && method === "ONLINE" && (
                <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700" role="status">{msgText(t, codNotice)}</p>
              )}
              {method === "COD" && codSavings > 0 && (
                <p className="text-sm">
                  <button type="button" className="font-semibold text-leaf-700 underline" onClick={() => setMethod("ONLINE")}>
                    {t("checkout.payment.saveOnline", { amount: rupees(codSavings) })}
                  </button>
                  <span className="text-ink-soft"> {(quote.prepaidOfferPaise ?? 0) > 0 ? t("checkout.payment.saveOnlineWhyOffer") : t("checkout.payment.saveOnlineWhy")}</span>
                </p>
              )}
              </>)}
            </section>
          </form>
        )}
      </div>

      <aside className="card grid h-max gap-4 p-5 lg:sticky lg:top-24">
        <h2 className="text-lg font-bold">{t("checkout.summary.title")}</h2>
        <ul className="grid gap-3 text-sm">
          {groupQuoteLines(quote.lines, quote.boxes).groups.map((g) => (
            <li key={g.box.bundleKey}><CartBoxGroup box={g.box} lines={g.lines} compact /></li>
          ))}
          {quote.lines.filter((l) => !l.bundleKey).map((l) => (
            <li key={l.key ?? l.variantId} className="flex justify-between gap-3">
              <span className="min-w-0">{l.productName} <span className="text-ink-faint">· {l.variantLabel} × {l.qty}</span></span>
              <span className="tnum shrink-0">{rupees(l.linePaise)}</span>
            </li>
          ))}
          {(quote.freeGifts ?? []).map((g) => (
            <li key={`gift-${g.variantId}`} className="flex justify-between gap-3">
              <span className="min-w-0">{g.productName} <span className="text-ink-faint">· {g.variantLabel} × {g.qty}</span> <span className="pill ml-1 bg-grain-100 text-grain-700">{t("checkout.summary.freeGift")}</span></span>
              <span className="tnum shrink-0">₹0</span>
            </li>
          ))}
        </ul>
        <CartUpsell placement="checkout" />
        {quote.offerNudges?.[0] && <OfferNudgeBar nudge={quote.offerNudges[0]} className="rounded-lg bg-grain-50 px-3 py-2" />}
        {quote.problems.map((p) => <p key={p} className="rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">{quoteText(t, p)}</p>)}
        <UpdateCartButton quote={quote} busy={loading || failed || busy} />
        <form onSubmit={(e) => { e.preventDefault(); setCoupon(couponInput.trim().toUpperCase()); }} className="flex gap-2 border-t border-line pt-4">
          <label htmlFor="cp" className="sr-only">{t("checkout.summary.couponLabel")}</label>
          <input id="cp" className="input min-w-0 uppercase" placeholder={t("checkout.summary.couponPlaceholder")} value={couponInput} onChange={(e) => setCouponInput(e.target.value)} />
          <button className="btn-ghost shrink-0" disabled={!couponInput.trim()}>{t("checkout.summary.apply")}</button>
        </form>
        {coupon && quote.referral && (
          <p className="flex justify-between gap-2 text-xs text-leaf-700"><span className="min-w-0"><b>{quote.referral.code}</b>: {quoteText(t, quote.referral.description)}</span>
            <button type="button" className="shrink-0 underline" onClick={removeCode}>{t("checkout.summary.remove")}</button></p>
        )}
        {user && quote.points.balance > 0 && (
          <label className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${usePoints ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
            <input type="checkbox" className="mt-0.5 accent-leaf-700" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)}
              disabled={quote.points.maxRedeemable < quote.points.minRedeem} />
            <span>
              <b>{t("checkout.summary.usePoints")}</b> <span className="text-ink-soft">· {t("checkout.summary.youHave", { count: quote.points.balance })}</span>
              <span className="block text-xs text-ink-soft">
                {quote.points.maxRedeemable < quote.points.minRedeem
                  ? t("checkout.summary.pointsMin", { count: quote.points.minRedeem })
                  : t("checkout.summary.pointsUpTo", { count: quote.points.maxRedeemable, amount: `₹${quote.points.maxRedeemable}` })}
              </span>
            </span>
          </label>
        )}
        {user && (quote.wallet?.balance ?? 0) > 0 && (
          <label className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${useWallet ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
            <input type="checkbox" className="mt-0.5 accent-leaf-700" checked={useWallet} onChange={(e) => setUseWallet(e.target.checked)} />
            <span>
              <b>{t("checkout.summary.useWallet")}</b> <span className="tnum text-ink-soft">· {t("checkout.summary.walletAvailable", { amount: rupees(quote.wallet!.balance, { decimals: true }) })}</span>
              <span className="block text-xs text-ink-soft">
                {useWallet
                  ? walletAll ? t("checkout.summary.walletCoversAll") : t(method === "COD" ? "checkout.summary.walletRestCod" : "checkout.summary.walletRestOnline", { amount: rupees(walletUsed, { decimals: true }) })
                  : t("checkout.summary.walletIdle")}
              </span>
            </span>
          </label>
        )}
        {coupon && quote.coupon && (
          <p className="flex justify-between gap-2 text-xs text-leaf-700"><span className="min-w-0">{rich(t("checkout.summary.couponApplied"), { code: <b>{quote.coupon.code}</b>, description: quote.coupon.description })}</span>
            <button type="button" className="shrink-0 underline" onClick={removeCode}>{t("checkout.summary.remove")}</button></p>
        )}
        {/* A code that doesn't work stops the order, so it must be removable too. */}
        {coupon && quote.couponError && (
          <p className="flex justify-between gap-2 text-xs text-red-700" role="alert"><span className="min-w-0">{quoteText(t, quote.couponError)}</span>
            <button type="button" className="shrink-0 underline" onClick={removeCode}>{t("checkout.summary.remove")}</button></p>
        )}
        {quote.offerNote && <p className="text-xs text-grain-700" role="status">{quoteText(t, quote.offerNote)}</p>}
        <dl className="grid gap-2 border-t border-line pt-4 text-sm">
          <Row k={t("checkout.summary.subtotal")} v={rupees(quote.subtotalPaise)} />
          {(quote.offersApplied ?? []).filter((o) => o.discountPaise > 0).map((o) => <Row key={o.id} k={t("checkout.summary.offer", { label: o.label })} v={`−${rupees(o.discountPaise)}`} accent />)}
          {(quote.boxes ?? []).filter((b) => b.complete && b.discountPaise > 0).map((b) => <Row key={b.bundleKey} k={t("cart.box.saving", { name: b.name })} v={`−${rupees(b.discountPaise)}`} accent />)}
          {quote.discountPaise - (quote.prepaidDiscountPaise ?? 0) - (quote.offerDiscountPaise ?? 0) - (quote.boxDiscountPaise ?? 0) > 0 && <Row k={quote.referral ? t("checkout.summary.referralDiscount") : t("checkout.summary.couponDiscount")} v={`−${rupees(quote.discountPaise - (quote.prepaidDiscountPaise ?? 0) - (quote.offerDiscountPaise ?? 0) - (quote.boxDiscountPaise ?? 0))}`} accent />}
          {(quote.prepaidDiscountPaise ?? 0) > 0 && <Row k={t("checkout.summary.onlineDiscount")} v={`−${rupees((quote.prepaidDiscountPaise ?? 0))}`} accent />}
          {quote.points.valuePaise > 0 && <Row k={t("checkout.summary.clubPoints", { count: quote.points.redeemed })} v={`−${rupees(quote.points.valuePaise)}`} accent />}
          <Row k={quote.localDelivery ? t("checkout.summary.localDelivery") : quote.express ? t("checkout.speed.expressShipping") : t("checkout.summary.shipping")} v={quote.shippingPaise ? rupees(quote.shippingPaise) : t("checkout.summary.free")} />
          {quote.codFeePaise > 0 && <Row k={t("checkout.summary.codFee")} v={rupees(quote.codFeePaise)} />}
          {quote.giftWrap && <Row k={t("checkout.summary.giftWrap")} v={quote.giftWrapPaise ? rupees(quote.giftWrapPaise) : t("checkout.summary.free")} />}
          <div className="flex justify-between gap-3 border-t border-line pt-3 text-base font-bold"><dt>{t("checkout.summary.total")}</dt><dd className="tnum">{rupees(quote.totalPaise)}</dd></div>
          <p className="tnum text-xs text-ink-faint">{t("checkout.summary.gst", { amount: rupees(quote.taxPaise, { decimals: true }) })}</p>
          {walletUsed > 0 && (
            <>
              <Row k={t("checkout.summary.paidFromWallet")} v={`−${rupees(walletUsed, { decimals: true })}`} accent />
              <div className="flex justify-between gap-3 font-bold"><dt>{walletAll ? t("checkout.summary.leftToPay") : method === "COD" && !advance ? t("checkout.summary.toPayOnDelivery") : t("checkout.summary.toPay")}</dt><dd className="tnum">{rupees(payable, { decimals: true })}</dd></div>
            </>
          )}
          {method === "COD" && !walletAll && advance && (
            <>
              <Row k={t("checkout.summary.payNowAdvance")} v={rupees(advance.now)} />
              <Row k={t("checkout.summary.payOnDelivery")} v={rupees(advance.later)} />
            </>
          )}
          {quote.mrpTotalPaise - quote.subtotalPaise + quote.discountPaise > 0 && (
            <p className="text-xs font-semibold text-leaf-700">{t("checkout.summary.youSave", { amount: rupees(quote.mrpTotalPaise - quote.subtotalPaise + quote.discountPaise) })}</p>
          )}
        </dl>
        {failed && !loading && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
            {t("common.networkError")} <button type="button" className="font-semibold underline" onClick={retry}>{t("common.retry")}</button>
          </p>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
        {codOtp && method === "COD" && (
          <div className="grid gap-2 rounded-lg border border-grain-300 bg-grain-50 px-3 py-3 text-sm" role="alert">
            <p>{t("checkout.codOtp.intro", { phone: codOtp.phone })}</p>
            {!codOtp.sent ? (
              <button
                type="button"
                className="btn-primary justify-self-start px-4 py-2"
                disabled={busy}
                onClick={async () => {
                  setError(null);
                  const r = await fetch("/api/orders/cod-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: addr.phone }) }).catch(() => null);
                  const jj = await r?.json().catch(() => null);
                  if (!r?.ok) return setError(jj?.error ?? t("common.networkError"));
                  setCodOtp({ ...codOtp, sent: true, dev: jj?.devCode });
                }}
              >
                {t("checkout.codOtp.send")}
              </button>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1">
                  <span className="label">{t("checkout.codOtp.label")}</span>
                  <input value={codOtp.code} onChange={(e) => setCodOtp({ ...codOtp, code: e.target.value.replace(/\D/g, "").slice(0, 6) })} inputMode="numeric" autoComplete="one-time-code" className="input w-36 tnum" />
                </label>
                <button type="submit" form="checkout" className="btn-primary px-4 py-2" disabled={busy || codOtp.code.length !== 6}>{t("checkout.codOtp.confirm")}</button>
                {codOtp.dev && <span className="text-xs text-ink-soft">{t("checkout.codOtp.dev", { code: codOtp.dev })}</span>}
              </div>
            )}
          </div>
        )}
        {similar && (
          <div className="grid gap-2 rounded-lg border border-grain-300 bg-grain-50 px-3 py-3 text-sm" role="alert">
            <p>{t("checkout.similar.warning", { number: similar.number, minutes: similar.minutes })}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary px-4 py-2"
                disabled={busy}
                onClick={() => {
                  confirmSimilar.current = true;
                  (document.getElementById("checkout") as HTMLFormElement | null)?.requestSubmit();
                }}
              >
                {t("checkout.similar.placeAnother")}
              </button>
              <Link href={`/order/${similar.number}`} className="btn-ghost px-4 py-2">{t("checkout.similar.view", { number: similar.number })}</Link>
            </div>
          </div>
        )}
        {belowMin > 0 && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm" role="status">{t("checkout.summary.minOrder", { min: rupees(quote.minOrderPaise), more: rupees(belowMin) })}</p>}
        {user || asGuest ? (
          <button form="checkout" className="btn-primary w-full py-3 text-center text-base" disabled={busy || loading || failed || quote.problems.length > 0 || belowMin > 0}>
            {busy ? t("checkout.summary.placing") : nothingToPay ? t("checkout.summary.placeFree") : walletAll ? t("checkout.summary.placeWallet") : method === "COD" ? (advance ? t("checkout.summary.payAdvance", { amount: rupees(advance.now) }) : t("checkout.summary.placeCod", { amount: rupees(payable) })) : t("checkout.summary.pay", { amount: rupees(payable) })}
          </button>
        ) : (
          <p className="text-center text-sm text-ink-soft">{t("checkout.summary.confirmMobile")}</p>
        )}
        <p className="text-center text-xs text-ink-faint">
          {t("checkout.summary.termsBefore")}<Link href="/policies/terms" className="underline">{t("checkout.summary.terms")}</Link>{t("checkout.summary.termsAnd")}<Link href="/policies/returns" className="underline">{t("checkout.summary.returns")}</Link>{t("checkout.summary.termsAfter")}
        </p>
      </aside>
    </div>
  );
}

function Step({ n, done }: { n: number; done?: boolean }) {
  return <span className={`grid h-7 w-7 place-items-center rounded-full text-sm ${done ? "bg-leaf-700 text-white" : "bg-leaf-100 text-leaf-800"}`}>{done ? "✓" : n}</span>;
}
function Field({ id, label, wide, hint, children }: { id: string; label: string; wide?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <label htmlFor={id} className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}
function Row({ k, v, accent }: { k: string; v: string; accent?: boolean }) {
  return <div className={`flex justify-between gap-3 ${accent ? "text-leaf-700" : ""}`}><dt className="min-w-0">{k}</dt><dd className="tnum shrink-0">{v}</dd></div>;
}
function PayOption({ checked, onChange, title, sub, disabled }: { checked: boolean; onChange: () => void; title: string; sub: string; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer gap-3 rounded-lg border p-4 ${checked ? "border-leaf-700 bg-leaf-50" : "border-line"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      <input type="radio" name="pay" checked={checked} onChange={onChange} disabled={disabled} className="mt-1 accent-leaf-700" />
      <span className="min-w-0 break-words"><b className="block">{title}</b><span className="text-sm text-ink-soft">{sub}</span></span>
    </label>
  );
}
