import type { DictShape, Paths } from "./core";
import type { Messages } from "./en";

/** A full translation: the same keys as English (missing or extra keys fail tsc). */
export type Dict = DictShape<Messages>;
/** One area of a translation, e.g. NS<"cart"> for ta/cart.ts. */
export type NS<K extends keyof Messages> = DictShape<Messages[K]>;
/** Every translation key: "cart.title", "checkout.payNow", … */
export type TKey = Paths<Messages>;
export type { Messages };
