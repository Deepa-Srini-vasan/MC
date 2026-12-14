import { Fragment, type ReactNode } from "react";
import { apiErrorText, translateMessage, type ApiErrorBody } from "@/i18n/apiError";
import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";

/**
 * Fills `{name}` placeholders in an already-translated sentence with React nodes, so bold or linked
 * parts keep the word order of each language: rich(t("x.y"), { amount: <b>₹50</b> }).
 * Placeholders without a node are left as text.
 */
export function rich(text: string, parts: Record<string, ReactNode>): ReactNode {
  return text.split(/(\{\w+\})/g).map((seg, i) => {
    const m = /^\{(\w+)\}$/.exec(seg);
    return <Fragment key={i}>{m && m[1] in parts ? parts[m[1]] : seg}</Fragment>;
  });
}

/** apiErrorText / translateMessage for the typed translators returned by useT() / getT(). */
export const apiText = (t: TFn<TKey>, body: ApiErrorBody | string, fallback?: string) => apiErrorText(t as unknown as TFn, body, fallback);
export const msgText = (t: TFn<TKey>, msg: string | null | undefined) => translateMessage(t as unknown as TFn, msg);
