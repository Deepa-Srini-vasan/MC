import { Fragment, type ReactNode } from "react";
import type { TFn } from "@/i18n/core";
import { apiErrorText, translateMessage, type ApiErrorBody } from "@/i18n/apiError";

/** Any translator (useT() / getT() are typed with their key union). */
type AnyT = TFn<never>;
const loose = (t: AnyT) => t as unknown as TFn;

/** apiErrorText / translateMessage for a typed translator. */
export const apiText = (t: AnyT, body: ApiErrorBody | string, fallback?: string) => apiErrorText(loose(t), body, fallback);
export const msgText = (t: AnyT, msg: string | null | undefined) => translateMessage(loose(t), msg);

/**
 * Fills `{name}` placeholders in a translated sentence with React nodes (e.g. a bold amount),
 * so word order stays the translator's: rich(t("cart.freeShipAdd"), { amount: <b>₹120</b> }).
 */
export function rich(s: string, nodes: Record<string, ReactNode>): ReactNode {
  return s.split(/(\{\w+\})/g).map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    return <Fragment key={i}>{m && m[1] in nodes ? nodes[m[1]] : part}</Fragment>;
  });
}

const BOX_HINT = " (packs in a box don't count)";

/**
 * Shows a sentence from the pricing engine (src/lib/catalog/pricing.ts, bundleMath.ts, codRisk.ts …) in the
 * visitor's language. Fixed sentences come from the `api` namespace; the few with numbers or names in
 * them are matched here and rebuilt from `cart.lib.*`. Anything else is shown as sent (English).
 */
export function quoteText(t: AnyT, msg: string | null | undefined): string {
  if (!msg) return "";
  if (t.locale === "en") return msg;
  const fixed = msgText(t, msg);
  if (fixed !== msg) return fixed;
  let m: RegExpExecArray | null;
  if ((m = /^(.+) is out of stock$/.exec(msg))) return t.dyn("cart.lib.outOfStock", { item: m[1] }, msg);
  if ((m = /^Only (\d+) left of (.+)$/.exec(msg))) return t.dyn("cart.lib.onlyLeft", { count: Number(m[1]), item: m[2] }, msg);
  const box = msg.endsWith(BOX_HINT);
  const core = box ? msg.slice(0, -BOX_HINT.length) : msg;
  if ((m = /^Referral discount needs an order of (₹[\d,.]+) or more$/.exec(core)))
    return t.dyn(box ? "cart.lib.referralMinBox" : "cart.lib.referralMin", { amount: m[1] }, msg);
  if ((m = /^Add items worth (₹[\d,.]+) more to use this coupon$/.exec(core)))
    return t.dyn(box ? "cart.lib.couponMinBox" : "cart.lib.couponMin", { amount: m[1] }, msg);
  if ((m = /^(Coupon|Referral) (\S+) can't be combined with “(.*)”\. We kept the offer because it saves you more\.$/.exec(msg))) {
    const label = m[3] === "the current offer" ? t.dyn("cart.lib.currentOffer") : m[3];
    return t.dyn(m[1] === "Coupon" ? "cart.lib.keptOfferCoupon" : "cart.lib.keptOfferReferral", { code: m[2], label }, msg);
  }
  if ((m = /^“(.*)” can't be combined with coupons\. Your code saves you more, so we applied it instead\.$/.exec(msg)))
    return t.dyn("cart.lib.droppedOffer", { label: m[1] }, msg);
  if ((m = /^(₹[\d,.]+) off your first order from a friend's referral$/.exec(msg))) return t.dyn("cart.lib.referralDesc", { amount: m[1] }, msg);
  if ((m = /^Add (\d+) more packs? to complete this box\.$/.exec(msg))) return t.dyn("cart.lib.boxShort", { count: Number(m[1]) }, msg);
  if ((m = /^Remove (\d+) packs?: this box holds fewer\.$/.exec(msg))) return t.dyn("cart.lib.boxOver", { count: Number(m[1]) }, msg);
  if ((m = /^This box allows at most (\d+) of each pack\.$/.exec(msg))) return t.dyn("cart.lib.boxMaxPerItem", { count: Number(m[1]) }, msg);
  return msg;
}
