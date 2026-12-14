/**
 * CSV for Excel / Google Sheets. Adds a UTF-8 byte-order mark so ₹ and Indian names show
 * correctly in Excel, and neutralises cells that start with = + - @ so a customer-entered
 * value can never run as a spreadsheet formula.
 */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return String(v);
    let s = v;
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Paise to a plain rupee number with two decimals (for spreadsheets). */
export const inr = (paise: number) => Math.round(paise) / 100;
